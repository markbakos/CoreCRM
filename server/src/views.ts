import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { loadFieldDefs } from "./custom-values.js";
import {
  compileFilter,
  fieldSpecs,
  filterSchema,
  newCtx,
  type Filter,
} from "./filters.js";
import { ApiError } from "./http-errors.js";
import type { WorkspaceAccess, WorkspaceMember } from "./roles.js";

const viewEntity = z.enum(["company", "contact", "deal", "task"]);
export const configSchema = z.strictObject({
  filter: filterSchema.optional(),
  sort: z
    .array(
      z.strictObject({
        field: z.string().max(60),
        dir: z.enum(["asc", "desc"]),
      }),
    )
    .max(3)
    .default([]),
  columns: z.array(z.string().max(60)).max(40).default([]),
  q: z.string().trim().max(100).optional(),
  archived: z.enum(["exclude", "include", "only"]).default("exclude"),
  // Deals only: the pipeline a board or table view belongs to.
  pipelineId: z.uuid().optional(),
});
const nameSchema = z.string().trim().min(1).max(60);
const maxViews = 100;

const viewSelect = `id, entity, name, owner_id is null as shared, config, is_default as "isDefault",
  version, created_by as "createdBy"`;

type ViewRow = {
  id: string;
  entity: string;
  shared: boolean;
  createdBy: string;
  version: number;
  isDefault: boolean;
};

function canEdit(view: ViewRow, member: WorkspaceMember) {
  if (!view.shared) return view.createdBy === member.userId;
  return member.role !== "member" || view.createdBy === member.userId;
}

export function registerViewRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const base = "/api/workspaces/:workspaceId/views";
  type P = { workspaceId: string };

  // A saved filter must still make sense: check it against the current fields.
  async function checkConfig(
    client: Parameters<Parameters<WorkspaceAccess>[2]>[0],
    workspaceId: string,
    entity: z.infer<typeof viewEntity>,
    config: z.infer<typeof configSchema>,
    member: WorkspaceMember,
  ) {
    if (entity === "task") {
      if (config.filter)
        throw new ApiError(
          400,
          "VALIDATION",
          "Task views cannot use filters yet.",
        );
      return;
    }
    const specs = fieldSpecs(
      entity,
      await loadFieldDefs(client, workspaceId, entity),
    );
    const ctx = newCtx("x", entity, [], member.userId, "UTC");
    compileFilter(config.filter as Filter | undefined, specs, ctx);
    for (const { field } of config.sort)
      if (!specs.get(field)?.sortable)
        throw new ApiError(400, "VALIDATION", `Cannot sort by "${field}".`);
    for (const column of config.columns)
      if (
        !specs.has(column) &&
        !["amount", "stage", "owner", "company"].includes(column) &&
        column !== "name" &&
        column !== "title"
      )
        throw new ApiError(400, "VALIDATION", `Unknown column "${column}".`);
  }

  app.get<{ Params: P }>(base, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const query = z
        .strictObject({ entity: viewEntity.optional() })
        .parse(request.query);
      const result = await client.query<ViewRow>(
        `select ${viewSelect} from public.views
         where workspace_id = $1 and archived_at is null and ($2::text is null or entity = $2)
           and (owner_id is null or owner_id = $3)
         order by entity, position, lower(name), id`,
        [request.params.workspaceId, query.entity ?? null, member.userId],
      );
      return {
        items: result.rows.map((view) => ({
          ...view,
          canEdit: canEdit(view, member),
        })),
      };
    }),
  );

  const createSchema = z.strictObject({
    entity: viewEntity,
    name: nameSchema,
    shared: z.boolean().default(false),
    isDefault: z.boolean().default(false),
    config: configSchema,
  });
  app.post<{ Params: P }>(base, async (request, reply) => {
    const view = await access(
      request,
      request.params.workspaceId,
      async (client, member) => {
        const input = createSchema.parse(request.body);
        const workspaceId = request.params.workspaceId;
        if (input.isDefault && (!input.shared || member.role === "member"))
          throw new ApiError(
            403,
            "FORBIDDEN",
            "Only owners and admins can set a default view for everyone.",
          );
        const count = await client.query<{ n: number }>(
          "select count(*)::int as n from public.views where workspace_id = $1 and archived_at is null and (owner_id is null or owner_id = $2)",
          [workspaceId, member.userId],
        );
        if (count.rows[0]!.n >= maxViews)
          throw new ApiError(
            409,
            "LIMIT",
            `There is room for ${maxViews} views. Delete some you no longer use.`,
          );
        await checkConfig(
          client,
          workspaceId,
          input.entity,
          input.config,
          member,
        );
        if (input.isDefault)
          await client.query(
            "update public.views set is_default = false where workspace_id = $1 and entity = $2 and owner_id is null and is_default",
            [workspaceId, input.entity],
          );
        const result = await client.query<ViewRow>(
          `insert into public.views (workspace_id, entity, name, owner_id, config, is_default, created_by, position)
         values ($1, $2, $3, $4, $5, $6, $7,
           coalesce((select max(position) + 1 from public.views where workspace_id = $1 and entity = $2), 0))
         returning ${viewSelect}`,
          [
            workspaceId,
            input.entity,
            input.name,
            input.shared ? null : member.userId,
            JSON.stringify(input.config),
            input.isDefault,
            member.userId,
          ],
        );
        return { ...result.rows[0]!, canEdit: true };
      },
    );
    return reply.code(201).send(view);
  });

  const updateSchema = z.strictObject({
    name: nameSchema.optional(),
    config: configSchema.optional(),
    shared: z.boolean().optional(),
    isDefault: z.boolean().optional(),
    expectedVersion: z.number().int().positive().max(2_147_483_647),
  });
  app.patch<{ Params: P & { viewId: string } }>(
    `${base}/:viewId`,
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        const workspaceId = request.params.workspaceId;
        const id = z.uuid().parse(request.params.viewId);
        const input = updateSchema.parse(request.body);
        const current = (
          await client.query<ViewRow & { owner_id: string | null }>(
            `select ${viewSelect}, owner_id from public.views
           where workspace_id = $1 and id = $2 and archived_at is null and (owner_id is null or owner_id = $3) for update`,
            [workspaceId, id, member.userId],
          )
        ).rows[0];
        if (!current) throw new ApiError(404, "NOT_FOUND", "View not found.");
        if (!canEdit(current, member))
          throw new ApiError(
            403,
            "FORBIDDEN",
            "Only its creator or an admin can change a shared view.",
          );
        if (current.version !== input.expectedVersion)
          throw new ApiError(
            409,
            "CONFLICT",
            "This view has changed. Reload and try again.",
          );
        const shared = input.shared ?? current.shared;
        const isDefault = shared
          ? (input.isDefault ?? current.isDefault)
          : false;
        if (isDefault !== current.isDefault && member.role === "member")
          throw new ApiError(
            403,
            "FORBIDDEN",
            "Only owners and admins can set a default view for everyone.",
          );
        if (input.config)
          await checkConfig(
            client,
            workspaceId,
            current.entity as z.infer<typeof viewEntity>,
            input.config,
            member,
          );
        if (isDefault && !current.isDefault)
          await client.query(
            "update public.views set is_default = false where workspace_id = $1 and entity = $2 and owner_id is null and is_default",
            [workspaceId, current.entity],
          );
        const result = await client.query<ViewRow>(
          `update public.views set name = coalesce($3, name), config = coalesce($4, config),
           owner_id = $5, is_default = $6
         where workspace_id = $1 and id = $2 returning ${viewSelect}`,
          [
            workspaceId,
            id,
            input.name ?? null,
            input.config ? JSON.stringify(input.config) : null,
            shared ? null : current.createdBy,
            isDefault,
          ],
        );
        return { ...result.rows[0]!, canEdit: true };
      }),
  );

  app.delete<{ Params: P & { viewId: string } }>(
    `${base}/:viewId`,
    async (request, reply) =>
      access(request, request.params.workspaceId, async (client, member) => {
        const workspaceId = request.params.workspaceId;
        const id = z.uuid().parse(request.params.viewId);
        const current = (
          await client.query<ViewRow>(
            `select ${viewSelect} from public.views
           where workspace_id = $1 and id = $2 and archived_at is null and (owner_id is null or owner_id = $3)`,
            [workspaceId, id, member.userId],
          )
        ).rows[0];
        if (!current) throw new ApiError(404, "NOT_FOUND", "View not found.");
        if (!canEdit(current, member))
          throw new ApiError(
            403,
            "FORBIDDEN",
            "Only its creator or an admin can delete a shared view.",
          );
        await client.query(
          "update public.views set archived_at = statement_timestamp(), is_default = false where workspace_id = $1 and id = $2",
          [workspaceId, id],
        );
        return undefined;
      }).then(() => reply.code(204).send()),
  );
}
