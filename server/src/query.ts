import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import { z } from "zod";
import { entities, loadFieldDefs, type Entity } from "./custom-values.js";
import { dealFrom, dealSelect } from "./deals.js";
import {
  compileFilter,
  fieldSpecs,
  filterSchema,
  newCtx,
  operatorsByType,
  type Filter,
} from "./filters.js";
import { ApiError } from "./http-errors.js";
import { recordSelects } from "./relationships.js";
import type { WorkspaceAccess } from "./roles.js";

const maxOffset = 100_000;

const sortSchema = z
  .array(
    z.strictObject({
      field: z.string().min(1).max(60),
      dir: z.enum(["asc", "desc"]).default("asc"),
    }),
  )
  .max(3);
export const queryBodySchema = z.strictObject({
  filter: filterSchema.optional(),
  sort: sortSchema.default([]),
  q: z.string().trim().max(100).optional(),
  archived: z.enum(["exclude", "include", "only"]).default("exclude"),
  after: z.string().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type QueryBody = z.infer<typeof queryBodySchema>;

// What each kind of list selects from, and what the plain search box looks at.
const sources = {
  company: {
    alias: "companies",
    from: "public.companies",
    select: recordSelects.company,
    search: (a: string, p: string) =>
      `(lower(${a}.name) like ${p} escape E'\\\\' or lower(${a}.domain) like ${p} escape E'\\\\' or lower(${a}.industry) like ${p} escape E'\\\\')`,
    defaultOrder: (a: string) => `lower(${a}.name), ${a}.id`,
  },
  contact: {
    alias: "contacts",
    from: "public.contacts",
    select: recordSelects.contact,
    search: (a: string, p: string) =>
      `(lower(${a}.name) like ${p} escape E'\\\\' or lower(${a}.email) like ${p} escape E'\\\\' or lower(${a}.phone) like ${p} escape E'\\\\' or lower(${a}.job_title) like ${p} escape E'\\\\'
        or exists (select 1 from public.contact_methods m where m.workspace_id = ${a}.workspace_id and m.contact_id = ${a}.id and lower(m.value) like ${p} escape E'\\\\'))`,
    defaultOrder: (a: string) => `lower(${a}.name), ${a}.id`,
  },
  deal: {
    alias: "d",
    from: dealFrom,
    select: dealSelect,
    search: (a: string, p: string) =>
      `(lower(${a}.title) like ${p} escape E'\\\\' or lower(coalesce(c.name, '')) like ${p} escape E'\\\\' or lower(coalesce(ct.name, '')) like ${p} escape E'\\\\')`,
    defaultOrder: (a: string) => `${a}.created_at desc, ${a}.id`,
  },
} as const;

function readOffset(after: string | undefined) {
  if (!after) return 0;
  try {
    const { o } = z
      .strictObject({ o: z.number().int().min(0).max(maxOffset) })
      .parse(JSON.parse(Buffer.from(after, "base64url").toString("utf8")));
    return o;
  } catch {
    throw new ApiError(
      400,
      "VALIDATION",
      "Clear the page cursor and try again.",
    );
  }
}

/** Runs a filtered, sorted, paged list for one kind of record. Shared with bulk actions. */
export async function runQuery(
  client: PoolClient,
  workspaceId: string,
  meId: string,
  entity: Entity,
  body: QueryBody,
) {
  const source = sources[entity];
  const defs = await loadFieldDefs(client, workspaceId, entity);
  const specs = fieldSpecs(entity, defs);
  const tz = (
    await client.query<{ time_zone: string }>(
      "select time_zone from public.workspaces where id = $1",
      [workspaceId],
    )
  ).rows[0]!.time_zone;
  const ctx = newCtx(source.alias, entity, [workspaceId], meId, tz);
  const a = source.alias;
  const conditions = [`${a}.workspace_id = $1`];
  if (body.archived === "exclude") conditions.push(`${a}.archived_at is null`);
  if (body.archived === "only") conditions.push(`${a}.archived_at is not null`);
  if (body.q) {
    const like = `%${body.q.replace(/[\\%_]/g, "\\$&").toLowerCase()}%`;
    conditions.push(source.search(a, ctx.add(like)));
  }
  conditions.push(compileFilter(body.filter as Filter | undefined, specs, ctx));
  const where = conditions.join(" and ");

  const order = body.sort.map(({ field, dir }) => {
    const spec = specs.get(field);
    if (!spec || !spec.sortable)
      throw new ApiError(400, "VALIDATION", `Cannot sort by "${field}".`);
    return `${spec.expr(ctx)} ${dir === "desc" ? "desc" : "asc"} nulls last`;
  });
  order.push(source.defaultOrder(a));

  const offset = readOffset(body.after);
  const limitParam = ctx.add(body.limit + 1);
  const offsetParam = ctx.add(offset);
  const result = await client.query<{ total: number; items: { id: string }[] }>(
    `select (select count(*)::int from ${source.from} where ${where}) as total,
       coalesce((select json_agg(page) from (
         select ${source.select} from ${source.from} where ${where}
         order by ${order.join(", ")} limit ${limitParam} offset ${offsetParam}
       ) page), '[]'::json) as items`,
    ctx.params,
  );
  const row = result.rows[0]!;
  const hasMore = row.items.length > body.limit;
  return {
    items: row.items.slice(0, body.limit),
    total: row.total,
    nextCursor: hasMore
      ? Buffer.from(JSON.stringify({ o: offset + body.limit })).toString(
          "base64url",
        )
      : null,
  };
}

/** Ids of everything a filter matches, up to a cap, for acting on a whole selection. */
export async function matchingIds(
  client: PoolClient,
  workspaceId: string,
  meId: string,
  entity: Entity,
  filter: Filter | undefined,
  q: string | undefined,
  archived: "exclude" | "include" | "only",
  cap: number,
) {
  const source = sources[entity];
  const specs = fieldSpecs(
    entity,
    await loadFieldDefs(client, workspaceId, entity),
  );
  const tz = (
    await client.query<{ time_zone: string }>(
      "select time_zone from public.workspaces where id = $1",
      [workspaceId],
    )
  ).rows[0]!.time_zone;
  const ctx = newCtx(source.alias, entity, [workspaceId], meId, tz);
  const a = source.alias;
  const conditions = [`${a}.workspace_id = $1`];
  if (archived === "exclude") conditions.push(`${a}.archived_at is null`);
  if (archived === "only") conditions.push(`${a}.archived_at is not null`);
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    conditions.push(source.search(a, ctx.add(like.toLowerCase())));
  }
  conditions.push(compileFilter(filter, specs, ctx));
  const result = await client.query<{ id: string }>(
    `select ${a}.id from ${source.from} where ${conditions.join(" and ")} order by ${a}.id limit ${ctx.add(cap + 1)}`,
    ctx.params,
  );
  return result.rows.map((row) => row.id);
}

export function registerQueryRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const base = "/api/workspaces/:workspaceId/query/:entity";
  type P = { Params: { workspaceId: string; entity: string } };

  // What a filter builder or column chooser can offer for this kind of record.
  app.get<P>(`${base}/fields`, async (request) =>
    access(request, request.params.workspaceId, async (client) => {
      const entity = z.enum(entities).parse(request.params.entity);
      const specs = fieldSpecs(
        entity,
        await loadFieldDefs(client, request.params.workspaceId, entity),
      );
      return {
        items: [...specs.values()].map((spec) => ({
          key: spec.key,
          label: spec.label,
          type: spec.type,
          operators: operatorsByType[spec.type],
          choices: spec.choices?.filter((c) => !c.archived) ?? null,
          custom: spec.custom ?? false,
          unit: spec.unit ?? (spec.key === "amount" ? "minor" : null),
          sortable: spec.sortable,
        })),
      };
    }),
  );

  app.post<P>(base, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const entity = z.enum(entities).parse(request.params.entity);
      const body = queryBodySchema.parse(request.body);
      return runQuery(
        client,
        request.params.workspaceId,
        member.userId,
        entity,
        body,
      );
    }),
  );
}
