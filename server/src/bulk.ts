import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import { z } from "zod";
import { recordActivity } from "./activities.js";
import {
  changedFields,
  entities,
  entityTable,
  loadFieldDefs,
  validateCustom,
  type CustomValues,
  type Entity,
} from "./custom-values.js";
import { filterSchema } from "./filters.js";
import { ApiError } from "./http-errors.js";
import { matchingIds } from "./query.js";
import { maxTagsPerRecord } from "./tags.js";
import type { WorkspaceAccess } from "./roles.js";

const maxSelected = 5000;

const actionSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("archive") }),
  z.strictObject({ type: z.literal("restore") }),
  z.strictObject({ type: z.literal("add_tag"), tagId: z.uuid() }),
  z.strictObject({ type: z.literal("remove_tag"), tagId: z.uuid() }),
  z.strictObject({
    type: z.literal("set_owner"),
    ownerId: z.string().min(1).max(100).nullable(),
  }),
  z.strictObject({ type: z.literal("move_stage"), stageId: z.uuid() }),
  z.strictObject({
    type: z.literal("set_field"),
    key: z.string().max(40),
    value: z.unknown(),
  }),
]);
const bodySchema = z.strictObject({
  selection: z.union([
    z.strictObject({ ids: z.array(z.uuid()).min(1).max(maxSelected) }),
    z.strictObject({
      filter: filterSchema.optional(),
      q: z.string().trim().max(100).optional(),
      archived: z.enum(["exclude", "include", "only"]).default("exclude"),
    }),
  ]),
  action: actionSchema,
});
type Action = z.infer<typeof actionSchema>;

type Outcome = { id: string; ok: boolean; changed?: boolean; error?: string };

const allowed: Record<Action["type"], readonly Entity[]> = {
  archive: entities,
  restore: entities,
  add_tag: entities,
  remove_tag: entities,
  set_owner: ["deal"],
  move_stage: ["deal"],
  set_field: entities,
};

async function applyOne(
  client: PoolClient,
  workspaceId: string,
  actorId: string,
  entity: Entity,
  id: string,
  action: Action,
  batchId: string,
  defs: Awaited<ReturnType<typeof loadFieldDefs>>,
): Promise<boolean> {
  const t = `public.${entityTable[entity]}`;
  const subject = { type: entity, id } as const;
  const row = (
    await client.query<{
      archived_at: string | null;
      custom: CustomValues;
      owner_id?: string | null;
      stage_id?: string;
      pipeline_id?: string;
    }>(
      `select archived_at, custom${entity === "deal" ? ", owner_id, stage_id, pipeline_id" : ""} from ${t}
       where workspace_id = $1 and id = $2 for update`,
      [workspaceId, id],
    )
  ).rows[0];
  if (!row) throw new ApiError(404, "NOT_FOUND", "Record not found.");
  switch (action.type) {
    case "archive":
    case "restore": {
      const archiving = action.type === "archive";
      if (!!row.archived_at === archiving) return false;
      await client.query(
        `update ${t} set archived_at = ${archiving ? "statement_timestamp()" : "null"} where workspace_id = $1 and id = $2`,
        [workspaceId, id],
      );
      await recordActivity(
        client,
        workspaceId,
        actorId,
        subject,
        archiving ? "archived" : "restored",
        { batchId },
      );
      return true;
    }
    case "add_tag": {
      const tag = await client.query(
        "select 1 from public.tags where workspace_id = $1 and id = $2",
        [workspaceId, action.tagId],
      );
      if (!tag.rowCount)
        throw new ApiError(400, "VALIDATION", "That tag does not exist.");
      const held = await client.query<{ n: number }>(
        "select count(*)::int as n from public.record_tags where workspace_id = $1 and subject_type = $2 and subject_id = $3 and tag_id <> $4",
        [workspaceId, entity, id, action.tagId],
      );
      if (held.rows[0]!.n >= maxTagsPerRecord)
        throw new ApiError(
          409,
          "LIMIT",
          `A record can have at most ${maxTagsPerRecord} tags.`,
        );
      const result = await client.query(
        `insert into public.record_tags (workspace_id, tag_id, subject_type, subject_id)
         select workspace_id, id, $3, $4 from public.tags where workspace_id = $1 and id = $2
         on conflict do nothing`,
        [workspaceId, action.tagId, entity, id],
      );
      return result.rowCount === 1;
    }
    case "remove_tag": {
      const result = await client.query(
        "delete from public.record_tags where workspace_id = $1 and tag_id = $2 and subject_type = $3 and subject_id = $4",
        [workspaceId, action.tagId, entity, id],
      );
      return result.rowCount === 1;
    }
    case "set_owner": {
      if (action.ownerId) {
        const member = await client.query(
          "select 1 from public.workspace_members where workspace_id = $1 and user_id = $2",
          [workspaceId, action.ownerId],
        );
        if (!member.rowCount)
          throw new ApiError(
            400,
            "VALIDATION",
            "Pick a member of this workspace.",
          );
      }
      if ((row.owner_id ?? null) === action.ownerId) return false;
      await client.query(
        "update public.deals set owner_id = $3 where workspace_id = $1 and id = $2",
        [workspaceId, id, action.ownerId],
      );
      const names = await client.query<{ id: string; name: string }>(
        "select id, name from public.auth_users where id = any($1::text[])",
        [[row.owner_id, action.ownerId].filter(Boolean)],
      );
      const nameOf = (userId: string | null | undefined) =>
        names.rows.find((n) => n.id === userId)?.name ?? null;
      await recordActivity(
        client,
        workspaceId,
        actorId,
        subject,
        "owner_changed",
        {
          from: nameOf(row.owner_id),
          to: nameOf(action.ownerId),
          batchId,
        },
      );
      return true;
    }
    case "move_stage": {
      if (row.stage_id === action.stageId) return false;
      const stages = await client.query<{
        id: string;
        name: string;
        kind: string;
        pipeline_id: string;
      }>(
        "select id, name, kind, pipeline_id from public.pipeline_stages where workspace_id = $1 and id = any($2::uuid[])",
        [workspaceId, [row.stage_id, action.stageId]],
      );
      const target = stages.rows.find((s) => s.id === action.stageId);
      if (!target || target.pipeline_id !== row.pipeline_id)
        throw new ApiError(
          400,
          "VALIDATION",
          "That stage belongs to another pipeline.",
        );
      // The same pipeline lock a single move takes, so positions stay unique.
      await client.query(
        "select id from public.pipelines where workspace_id = $1 and id = $2 for update",
        [workspaceId, row.pipeline_id],
      );
      await client.query(
        `update public.deals set stage_id = $3,
           position = (select coalesce(max(position) + 1, 0) from public.deals where workspace_id = $1 and stage_id = $3)
         where workspace_id = $1 and id = $2`,
        [workspaceId, id, action.stageId],
      );
      await recordActivity(
        client,
        workspaceId,
        actorId,
        subject,
        "stage_changed",
        {
          from: stages.rows.find((s) => s.id === row.stage_id)?.name ?? null,
          to: target.name,
          toKind: target.kind,
          batchId,
        },
      );
      return true;
    }
    case "set_field": {
      const next = await validateCustom(
        client,
        workspaceId,
        defs,
        { [action.key]: action.value },
        row.custom,
        "update",
      );
      const changes = changedFields(defs, row.custom, next);
      if (!changes.length) return false;
      await client.query(
        `update ${t} set custom = $3 where workspace_id = $1 and id = $2`,
        [workspaceId, id, JSON.stringify(next)],
      );
      for (const change of changes)
        await recordActivity(
          client,
          workspaceId,
          actorId,
          subject,
          "field_changed",
          { ...change, batchId },
        );
      return true;
    }
  }
}

export function registerBulkRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  app.post<{ Params: { workspaceId: string; entity: string } }>(
    "/api/workspaces/:workspaceId/bulk/:entity",
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        const workspaceId = request.params.workspaceId;
        const entity = z.enum(entities).parse(request.params.entity);
        const input = bodySchema.parse(request.body);
        if (!allowed[input.action.type].includes(entity))
          throw new ApiError(
            400,
            "VALIDATION",
            "That change does not apply to this kind of record.",
          );
        let selected: string[];
        if ("ids" in input.selection)
          selected = [...new Set(input.selection.ids)];
        else {
          selected = await matchingIds(
            client,
            workspaceId,
            member.userId,
            entity,
            input.selection.filter,
            input.selection.q,
            input.selection.archived,
            maxSelected,
          );
          if (selected.length > maxSelected)
            throw new ApiError(
              400,
              "VALIDATION",
              `That is more than ${maxSelected} records. Narrow the filter and do it in parts.`,
            );
        }
        const defs = await loadFieldDefs(client, workspaceId, entity);
        const batchId = randomUUID();
        const results: Outcome[] = [];
        // Each record stands alone: one that cannot change does not stop the others.
        for (const id of selected) {
          await client.query("savepoint bulk_record");
          try {
            const changed = await applyOne(
              client,
              workspaceId,
              member.userId,
              entity,
              id,
              input.action,
              batchId,
              defs,
            );
            await client.query("release savepoint bulk_record");
            results.push({ id, ok: true, changed });
          } catch (error) {
            await client.query("rollback to savepoint bulk_record");
            const message =
              error instanceof ApiError
                ? error.message
                : (error as { constraint?: string }).constraint ===
                    "deals_contact_company_match"
                  ? "Its contact and company no longer match."
                  : "This record could not be changed.";
            if (
              !(error instanceof ApiError) &&
              !(error as { constraint?: string }).constraint
            )
              throw error;
            results.push({ id, ok: false, error: message });
          }
        }
        return {
          batchId,
          requested: selected.length,
          changed: results.filter((r) => r.ok && r.changed).length,
          unchanged: results.filter((r) => r.ok && !r.changed).length,
          failed: results.filter((r) => !r.ok).length,
          results,
        };
      }),
  );
}
