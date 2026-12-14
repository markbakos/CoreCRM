import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { recordActivity, recordArchiveChange } from "./activities.js";
import {
  changedFields,
  customInputSchema,
  loadFieldDefs,
  validateCustom,
  type CustomValues,
} from "./custom-values.js";
import {
  methodsSchema,
  methodsSelect,
  replaceMethods,
} from "./contact-methods.js";
import { ApiError } from "./http-errors.js";
import type { WorkspaceAccess } from "./roles.js";
import { escapeLike } from "./filters.js";

const name = z.string().trim().min(1).max(100);
const archivedAt = z.iso.datetime({ offset: true }).nullable();
const companyFields = {
  name,
  domain: z
    .string()
    .trim()
    .max(253)
    .refine(
      (value) =>
        !value ||
        /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(value),
    ),
  industry: z.string().trim().max(100),
  notes: z.string().max(5000),
  archivedAt,
  custom: customInputSchema.optional(),
};
const contactFields = {
  name,
  email: z
    .string()
    .trim()
    .max(254)
    .refine((value) => !value || z.email().safeParse(value).success),
  phone: z.string().trim().max(50),
  jobTitle: z.string().trim().max(100),
  notes: z.string().max(5000),
  companyId: z.uuid().nullable(),
  archivedAt,
  custom: customInputSchema.optional(),
  methods: methodsSchema.optional(),
};
const pageSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  after: z.string().max(1500).optional(),
  sort: z.enum(["asc", "desc"]).default("asc"),
  q: z.string().trim().max(100).optional(),
  archived: z.enum(["exclude", "include", "only"]).default("exclude"),
});
const recordIdSchema = z.uuid();
const cursorSchema = z.strictObject({
  id: z.uuid(),
  name: z.string().max(100),
  sort: z.enum(["asc", "desc"]),
});
function readCursor(value: string | undefined, sort: "asc" | "desc") {
  if (!value) return null;
  try {
    const cursor = cursorSchema.parse(
      JSON.parse(Buffer.from(value, "base64url").toString("utf8")),
    );
    if (cursor.sort !== sort) throw new Error();
    return cursor;
  } catch {
    throw new ApiError(
      400,
      "VALIDATION",
      "Clear the page cursor and try again.",
    );
  }
}

const resources = [
  {
    table: "companies",
    fields: companyFields,
    createDefaults: {
      domain: companyFields.domain.default(""),
      industry: companyFields.industry.default(""),
      notes: companyFields.notes.default(""),
    },
    columns: ["name", "domain", "industry", "notes", "archived_at", "custom"],
    keys: ["name", "domain", "industry", "notes", "archivedAt", "custom"],
    select: `id, name, coalesce(domain, '') as domain, coalesce(industry, '') as industry,
      coalesce(notes, '') as notes, archived_at as "archivedAt", version, custom,
      coalesce((select json_agg(json_build_object('id', t.id, 'name', t.name, 'color', t.color) order by lower(t.name))
        from public.record_tags r join public.tags t on t.workspace_id = r.workspace_id and t.id = r.tag_id
        where r.workspace_id = companies.workspace_id and r.subject_type = 'company' and r.subject_id = companies.id), '[]'::json) as tags,
      (select count(*)::int from public.contacts c where c.workspace_id = companies.workspace_id and c.company_id = companies.id and c.archived_at is null) as "contactCount"`,
  },
  {
    table: "contacts",
    fields: contactFields,
    createDefaults: {
      email: contactFields.email.default(""),
      phone: contactFields.phone.default(""),
      jobTitle: contactFields.jobTitle.default(""),
      notes: contactFields.notes.default(""),
      companyId: contactFields.companyId.default(null),
    },
    columns: [
      "name",
      "email",
      "phone",
      "job_title",
      "notes",
      "company_id",
      "archived_at",
      "custom",
    ],
    keys: [
      "name",
      "email",
      "phone",
      "jobTitle",
      "notes",
      "companyId",
      "archivedAt",
      "custom",
    ],
    select: `id, name, coalesce(email, '') as email, coalesce(phone, '') as phone,
      coalesce(job_title, '') as "jobTitle", coalesce(notes, '') as notes,
      company_id as "companyId", archived_at as "archivedAt", version, custom,
      ${methodsSelect},
      coalesce((select json_agg(json_build_object('id', t.id, 'name', t.name, 'color', t.color) order by lower(t.name))
        from public.record_tags r join public.tags t on t.workspace_id = r.workspace_id and t.id = r.tag_id
        where r.workspace_id = contacts.workspace_id and r.subject_type = 'contact' and r.subject_id = contacts.id), '[]'::json) as tags,
      (select c.name from public.companies c where c.workspace_id = contacts.workspace_id and c.id = contacts.company_id) as "companyName"`,
  },
] as const;

export const recordSelects = {
  company: resources[0].select,
  contact: resources[1].select,
};

const subjectOfTable = (table: "companies" | "contacts") =>
  table === "companies" ? "company" : "contact";

export function registerRelationshipRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  for (const resource of resources) {
    const path = `/api/workspaces/:workspaceId/${resource.table}`;
    // Text fields may be left out when creating; they start empty.
    const createSchema = z.strictObject({
      ...resource.fields,
      ...resource.createDefaults,
      archivedAt: archivedAt.default(null),
      requestId: z.uuid().optional(),
    });
    const updateSchema = z.strictObject({
      ...resource.fields,
      expectedVersion: z.number().int().positive().max(2_147_483_647),
    });
    const table = `public.${resource.table}`;

    app.get<{ Params: { workspaceId: string } }>(path, async (request) =>
      access(request, request.params.workspaceId, async (client) => {
        const { limit, after, q, archived, sort } = pageSchema.parse(
          request.query,
        );
        const cursor = readCursor(after, sort);
        const search = q ? `%${escapeLike(q)}%` : null;
        const searchColumns =
          resource.table === "companies"
            ? ["name", "domain", "industry"]
            : ["name", "email", "phone", "job_title"];
        const predicate = `workspace_id = $1
          and ($2::text is null or (${searchColumns.map((column) => `${column} ilike $2 escape E'\\\\'`).join(" or ")}))
          and ($3::text = 'include' or ($3 = 'exclude' and archived_at is null)
            or ($3 = 'only' and archived_at is not null))`;
        const filters = [request.params.workspaceId, search, archived];
        // One statement gives rows and total the same snapshot without loading all records.
        const result = await client.query<{
          items: { id: string; name: string }[];
          total: number;
        }>(
          `select (select count(*)::int from ${table} where ${predicate}) as total,
           coalesce((select json_agg(page) from (
             select ${resource.select} from ${table} where ${predicate}
             and ($4::text is null or (lower(name), id) ${sort === "asc" ? ">" : "<"} (lower($4), $5::uuid))
             order by lower(name) ${sort}, id ${sort} limit $6
           ) page), '[]'::json) as items`,
          [...filters, cursor?.name ?? null, cursor?.id ?? null, limit + 1],
        );
        const row = result.rows[0];
        const items = row?.items.slice(0, limit) ?? [];
        const last = items.at(-1);
        return {
          items,
          total: row?.total ?? 0,
          nextCursor:
            row && row.items.length > limit && last
              ? Buffer.from(
                  JSON.stringify({ id: last.id, name: last.name, sort }),
                ).toString("base64url")
              : null,
        };
      }),
    );

    app.get<{ Params: { workspaceId: string; recordId: string } }>(
      `${path}/:recordId`,
      async (request) =>
        access(request, request.params.workspaceId, async (client) => {
          const recordId = recordIdSchema.parse(request.params.recordId);
          const result = await client.query(
            `select ${resource.select} from ${table} where workspace_id = $1 and id = $2`,
            [request.params.workspaceId, recordId],
          );
          if (!result.rowCount)
            throw new ApiError(404, "NOT_FOUND", "Record not found.");
          return result.rows[0];
        }),
    );

    app.post<{ Params: { workspaceId: string } }>(
      path,
      async (request, reply) => {
        const record = await access(
          request,
          request.params.workspaceId,
          async (client, member) => {
            const input = createSchema.parse(request.body);
            const entity = subjectOfTable(resource.table);
            const custom = await validateCustom(
              client,
              request.params.workspaceId,
              await loadFieldDefs(client, request.params.workspaceId, entity),
              input.custom,
              {},
              "create",
            );
            const values = resource.keys.map((key) =>
              key === "custom"
                ? JSON.stringify(custom)
                : input[key as keyof typeof input],
            );
            const placeholders = resource.columns.map(
              (_, index) => `$${index + 4}`,
            );
            const creationHash = createHash("sha256")
              .update(
                JSON.stringify([
                  values,
                  "methods" in input ? input.methods : null,
                ]),
              )
              .digest("hex");
            const result = await client.query(
              `insert into ${table} (workspace_id, creation_key, creation_hash, ${resource.columns.join(", ")})
           values ($1, $2, $3, ${placeholders.join(", ")})
           on conflict (workspace_id, creation_key) do nothing
           returning ${resource.select}`,
              [
                request.params.workspaceId,
                input.requestId ?? null,
                creationHash,
                ...values,
              ],
            );
            if (result.rowCount) {
              await recordActivity(
                client,
                request.params.workspaceId,
                member.userId,
                { type: subjectOfTable(resource.table), id: result.rows[0].id },
                "created",
              );
              if ("methods" in input && input.methods) {
                const [, email, phone] = values as string[];
                await replaceMethods(
                  client,
                  request.params.workspaceId,
                  result.rows[0].id,
                  { email: email ?? "", phone: phone ?? "" },
                  input.methods,
                );
                return (
                  await client.query(
                    `select ${resource.select} from ${table} where workspace_id = $1 and id = $2`,
                    [request.params.workspaceId, result.rows[0].id],
                  )
                ).rows[0];
              }
              return result.rows[0];
            }
            const replay = await client.query(
              `select ${resource.select} from ${table}
               where workspace_id = $1 and creation_key = $2 and creation_hash = $3`,
              [request.params.workspaceId, input.requestId, creationHash],
            );
            if (!replay.rowCount)
              throw new ApiError(
                409,
                "CONFLICT",
                "This create request already saved different values. Refresh the list before trying again.",
              );
            return replay.rows[0];
          },
        );
        return reply.code(201).send(record);
      },
    );

    app.patch<{ Params: { workspaceId: string; recordId: string } }>(
      `${path}/:recordId`,
      async (request) =>
        access(request, request.params.workspaceId, async (client, member) => {
          const recordId = recordIdSchema.parse(request.params.recordId);
          const input = updateSchema.parse(request.body);
          const before = (
            await client.query<{
              archived_at: Date | null;
              custom: CustomValues;
            }>(
              `select archived_at, custom from ${table} where workspace_id = $1 and id = $2 for update`,
              [request.params.workspaceId, recordId],
            )
          ).rows[0];
          const entity = subjectOfTable(resource.table);
          const defs = await loadFieldDefs(
            client,
            request.params.workspaceId,
            entity,
          );
          const custom = await validateCustom(
            client,
            request.params.workspaceId,
            defs,
            input.custom,
            before?.custom ?? {},
            "update",
          );
          const values = resource.keys.map((key) =>
            key === "custom"
              ? JSON.stringify(custom)
              : input[key as keyof typeof input],
          );
          const assignments = resource.columns.map(
            (column, index) => `${column} = $${index + 4}`,
          );
          const result = await client.query(
            `update ${table} set ${assignments.join(", ")}
           where workspace_id = $1 and id = $2 and version = $3 returning ${resource.select}`,
            [
              request.params.workspaceId,
              recordId,
              input.expectedVersion,
              ...values,
            ],
          );
          if (result.rowCount) {
            if (before)
              for (const change of changedFields(defs, before.custom, custom))
                await recordActivity(
                  client,
                  request.params.workspaceId,
                  member.userId,
                  { type: entity, id: recordId },
                  "field_changed",
                  change,
                );
            if (before)
              await recordArchiveChange(
                client,
                request.params.workspaceId,
                member.userId,
                { type: subjectOfTable(resource.table), id: recordId },
                before.archived_at,
                input.archivedAt,
              );
            if ("methods" in input && input.methods) {
              const [, email, phone] = values as string[];
              await replaceMethods(
                client,
                request.params.workspaceId,
                recordId,
                { email: email ?? "", phone: phone ?? "" },
                input.methods,
              );
              return (
                await client.query(
                  `select ${resource.select} from ${table} where workspace_id = $1 and id = $2`,
                  [request.params.workspaceId, recordId],
                )
              ).rows[0];
            }
            return result.rows[0];
          }
          const existing = await client.query(
            `select 1 from ${table} where workspace_id = $1 and id = $2`,
            [request.params.workspaceId, recordId],
          );
          if (existing.rowCount)
            throw new ApiError(
              409,
              "CONFLICT",
              "Record has changed. Reload and try again.",
            );
          throw new ApiError(404, "NOT_FOUND", "Record not found.");
        }),
    );
  }
}
