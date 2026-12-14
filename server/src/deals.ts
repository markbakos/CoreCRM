import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import { z } from "zod";
import { currencyCode } from "./currency.js";
import {
  memberNames,
  recordActivity,
  recordArchiveChange,
} from "./activities.js";
import {
  changedFields,
  customInputSchema,
  loadFieldDefs,
  validateCustom,
  type CustomValues,
} from "./custom-values.js";
import { ApiError } from "./http-errors.js";
import { taskBucket } from "./tasks.js";
import type { WorkspaceAccess } from "./roles.js";
import { escapeLike } from "./filters.js";

const maxListed = 1000;
const closeFields = {
  expectedCloseOn: z.iso.date().nullable(),
  closeReason: z.string().trim().max(200).nullable(),
};
const dealFields = {
  title: z.string().trim().min(1).max(120),
  companyId: z.uuid().nullable(),
  contactId: z.uuid().nullable(),
  ownerId: z.string().min(1).max(100).nullable(),
  amountMinor: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  notes: z.string().max(5000),
  custom: customInputSchema.optional(),
};
const createSchema = z.strictObject({
  ...dealFields,
  // Left out, these start empty.
  companyId: dealFields.companyId.default(null),
  contactId: dealFields.contactId.default(null),
  ownerId: dealFields.ownerId.default(null),
  amountMinor: dealFields.amountMinor.default(null),
  notes: dealFields.notes.default(""),
  expectedCloseOn: closeFields.expectedCloseOn.default(null),
  closeReason: closeFields.closeReason.default(null),
  stageId: z.uuid(),
  currency: currencyCode.optional(),
  requestId: z.uuid().optional(),
});
const updateSchema = z.strictObject({
  ...dealFields,
  ...closeFields,
  currency: currencyCode,
  archivedAt: z.iso.datetime({ offset: true }).nullable(),
  expectedVersion: z.number().int().positive().max(2_147_483_647),
});
const moveSchema = z.strictObject({
  stageId: z.uuid(),
  beforeId: z.uuid().nullable(),
});
const listSchema = z.strictObject({
  pipelineId: z.uuid(),
  q: z.string().trim().max(100).optional(),
  ownerId: z.string().max(100).optional(),
  archived: z.enum(["exclude", "include"]).default("exclude"),
});

export const dealSelect = `d.id, d.title, d.company_id as "companyId", c.name as "companyName",
  d.contact_id as "contactId", ct.name as "contactName", d.owner_id as "ownerId",
  u.name as "ownerName", d.pipeline_id as "pipelineId", d.stage_id as "stageId",
  d.position, d.amount_minor::float8 as "amountMinor", d.currency,
  d.expected_close_on::text as "expectedCloseOn", d.close_reason as "closeReason",
  d.notes, d.archived_at as "archivedAt", d.version, d.custom,
  coalesce((select json_agg(json_build_object('id', tg.id, 'name', tg.name, 'color', tg.color) order by lower(tg.name))
    from public.record_tags r join public.tags tg on tg.workspace_id = r.workspace_id and tg.id = r.tag_id
    where r.workspace_id = d.workspace_id and r.subject_type = 'deal' and r.subject_id = d.id), '[]'::json) as tags,
  (select json_build_object('id', t.id, 'title', t.title, 'dueOn', t.due_on::text,
            'dueTime', to_char(t.due_time, 'HH24:MI'), 'bucket', ${taskBucket("t", "w")})
     from public.tasks t join public.workspaces w on w.id = t.workspace_id
     where t.workspace_id = d.workspace_id and t.deal_id = d.id
       and t.completed_at is null and t.archived_at is null
     order by t.due_on nulls last, t.due_time nulls last, t.created_at, t.id limit 1) as "nextTask"`;
export const dealFrom = `public.deals d
  left join public.companies c on c.workspace_id = d.workspace_id and c.id = d.company_id
  left join public.contacts ct on ct.workspace_id = d.workspace_id and ct.id = d.contact_id
  left join public.auth_users u on u.id = d.owner_id`;

async function readDeal(client: PoolClient, workspaceId: string, id: string) {
  const result = await client.query(
    `select ${dealSelect} from ${dealFrom} where d.workspace_id = $1 and d.id = $2`,
    [workspaceId, id],
  );
  if (!result.rowCount) throw new ApiError(404, "NOT_FOUND", "Deal not found.");
  return result.rows[0];
}

export function registerDealRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const path = "/api/workspaces/:workspaceId/deals";
  type Params = { Params: { workspaceId: string; dealId: string } };

  app.get<{ Params: { workspaceId: string }; Querystring: unknown }>(
    path,
    async (request) =>
      access(request, request.params.workspaceId, async (client) => {
        const filters = listSchema.parse(request.query);
        const search = filters.q
          ? `%${escapeLike(filters.q.toLowerCase())}%`
          : null;
        const result = await client.query(
          `select ${dealSelect} from ${dealFrom}
           join public.pipeline_stages s on s.workspace_id = d.workspace_id and s.id = d.stage_id
           where d.workspace_id = $1 and d.pipeline_id = $2
             and ($3 = 'include' or d.archived_at is null)
             and ($4::text is null or lower(d.title) like $4 or lower(coalesce(c.name, '')) like $4
                  or lower(coalesce(ct.name, '')) like $4)
             and ($5::text is null or d.owner_id = $5)
           order by s.position, d.position, d.id limit ${maxListed + 1}`,
          [
            request.params.workspaceId,
            filters.pipelineId,
            filters.archived,
            search,
            filters.ownerId ?? null,
          ],
        );
        return {
          items: result.rows.slice(0, maxListed),
          truncated: result.rows.length > maxListed,
        };
      }),
  );

  app.get<Params>(`${path}/:dealId`, async (request) =>
    access(request, request.params.workspaceId, (client) =>
      readDeal(
        client,
        request.params.workspaceId,
        z.uuid().parse(request.params.dealId),
      ),
    ),
  );

  app.post<{ Params: { workspaceId: string } }>(
    path,
    async (request, reply) => {
      const deal = await access(
        request,
        request.params.workspaceId,
        async (client, member) => {
          const workspaceId = request.params.workspaceId;
          const input = createSchema.parse(request.body);
          const stage = await client.query(
            "select 1 from public.pipeline_stages where workspace_id = $1 and id = $2",
            [workspaceId, input.stageId],
          );
          if (!stage.rowCount)
            throw new ApiError(400, "VALIDATION", "Choose a valid stage.");
          const custom = await validateCustom(
            client,
            workspaceId,
            await loadFieldDefs(client, workspaceId, "deal"),
            input.custom,
            {},
            "create",
          );
          const creationHash = createHash("sha256")
            .update(
              JSON.stringify([
                input.stageId,
                input.title,
                input.companyId,
                input.contactId,
                input.ownerId,
                input.amountMinor,
                input.currency ?? null,
                input.expectedCloseOn,
                input.closeReason,
                input.notes,
                custom,
              ]),
            )
            .digest("hex");
          const inserted = await client.query<{ id: string }>(
            `insert into public.deals (workspace_id, creation_key, creation_hash, pipeline_id, stage_id,
             position, company_id, contact_id, owner_id, title, amount_minor, currency, expected_close_on, close_reason, notes, custom)
           select $1, $2, $3, s.pipeline_id, s.id,
             coalesce((select max(x.position) + 1 from public.deals x
                       where x.workspace_id = $1 and x.stage_id = s.id), 0),
             $4, $5, $6, $7, $8,
             coalesce($9, (select default_currency from public.workspaces where id = $1)), $10, $11, $12, $14
           from public.pipeline_stages s where s.workspace_id = $1 and s.id = $13
           on conflict (workspace_id, creation_key) do nothing returning id`,
            [
              workspaceId,
              input.requestId ?? null,
              creationHash,
              input.companyId,
              input.contactId,
              input.ownerId,
              input.title,
              input.amountMinor,
              input.currency ?? null,
              input.expectedCloseOn,
              input.closeReason,
              input.notes,
              input.stageId,
              JSON.stringify(custom),
            ],
          );
          let id = inserted.rows[0]?.id;
          if (id)
            await recordActivity(
              client,
              workspaceId,
              member.userId,
              { type: "deal", id },
              "created",
            );
          else {
            const replay = await client.query<{ id: string }>(
              `select id from public.deals
             where workspace_id = $1 and creation_key = $2 and creation_hash = $3`,
              [workspaceId, input.requestId, creationHash],
            );
            id = replay.rows[0]?.id;
            if (!id)
              throw new ApiError(
                409,
                "CONFLICT",
                "This create request already saved different values. Refresh the board before trying again.",
              );
          }
          return readDeal(client, workspaceId, id);
        },
      );
      return reply.code(201).send(deal);
    },
  );

  app.patch<Params>(`${path}/:dealId`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const workspaceId = request.params.workspaceId;
      const dealId = z.uuid().parse(request.params.dealId);
      const input = updateSchema.parse(request.body);
      const before = (
        await client.query<{
          owner_id: string | null;
          amount_minor: string | null;
          currency: string;
          archived_at: Date | null;
          custom: CustomValues;
        }>(
          `select owner_id, amount_minor, currency, archived_at, custom from public.deals
           where workspace_id = $1 and id = $2 for update`,
          [workspaceId, dealId],
        )
      ).rows[0];
      const defs = await loadFieldDefs(client, workspaceId, "deal");
      const custom = await validateCustom(
        client,
        workspaceId,
        defs,
        input.custom,
        before?.custom ?? {},
        "update",
      );
      const result = await client.query(
        `update public.deals set title = $4, company_id = $5, contact_id = $6, owner_id = $7,
           amount_minor = $8, currency = $9, expected_close_on = $10, close_reason = $11,
           notes = $12, archived_at = $13, custom = $14
         where workspace_id = $1 and id = $2 and version = $3 returning id`,
        [
          workspaceId,
          dealId,
          input.expectedVersion,
          input.title,
          input.companyId,
          input.contactId,
          input.ownerId,
          input.amountMinor,
          input.currency,
          input.expectedCloseOn,
          input.closeReason,
          input.notes,
          input.archivedAt,
          JSON.stringify(custom),
        ],
      );
      if (result.rowCount && before) {
        const subject = { type: "deal", id: dealId } as const;
        for (const change of changedFields(defs, before.custom, custom))
          await recordActivity(
            client,
            workspaceId,
            member.userId,
            subject,
            "field_changed",
            change,
          );
        await recordArchiveChange(
          client,
          workspaceId,
          member.userId,
          subject,
          before.archived_at,
          input.archivedAt,
        );
        if (before.owner_id !== input.ownerId) {
          const names = await memberNames(client, [
            before.owner_id,
            input.ownerId,
          ]);
          await recordActivity(
            client,
            workspaceId,
            member.userId,
            subject,
            "owner_changed",
            {
              from: before.owner_id
                ? (names.get(before.owner_id) ?? null)
                : null,
              to: input.ownerId ? (names.get(input.ownerId) ?? null) : null,
            },
          );
        }
        const amount =
          before.amount_minor === null ? null : Number(before.amount_minor);
        if (amount !== input.amountMinor || before.currency !== input.currency)
          await recordActivity(
            client,
            workspaceId,
            member.userId,
            subject,
            "amount_changed",
            {
              from: amount,
              fromCurrency: before.currency,
              to: input.amountMinor,
              toCurrency: input.currency,
            },
          );
      }
      if (result.rowCount) return readDeal(client, workspaceId, dealId);
      const existing = await client.query(
        "select 1 from public.deals where workspace_id = $1 and id = $2",
        [workspaceId, dealId],
      );
      if (existing.rowCount)
        throw new ApiError(
          409,
          "CONFLICT",
          "Deal has changed. Reload and try again.",
        );
      throw new ApiError(404, "NOT_FOUND", "Deal not found.");
    }),
  );

  app.post<Params>(`${path}/:dealId/move`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const workspaceId = request.params.workspaceId;
      const dealId = z.uuid().parse(request.params.dealId);
      const input = moveSchema.parse(request.body);
      const found = await client.query<{
        pipeline_id: string;
        stage_id: string;
      }>(
        "select pipeline_id, stage_id from public.deals where workspace_id = $1 and id = $2",
        [workspaceId, dealId],
      );
      const pipelineId = found.rows[0]?.pipeline_id;
      if (!pipelineId) throw new ApiError(404, "NOT_FOUND", "Deal not found.");
      // Serialize reordering within a pipeline so concurrent moves cannot interleave.
      await client.query(
        "select 1 from public.pipelines where workspace_id = $1 and id = $2 for update",
        [workspaceId, pipelineId],
      );
      const stage = await client.query(
        "select 1 from public.pipeline_stages where workspace_id = $1 and pipeline_id = $2 and id = $3",
        [workspaceId, pipelineId, input.stageId],
      );
      if (!stage.rowCount)
        throw new ApiError(
          400,
          "VALIDATION",
          "Choose a stage in this pipeline.",
        );
      const siblings = await client.query<{ id: string }>(
        `select id from public.deals
         where workspace_id = $1 and stage_id = $2 and id <> $3 order by position, id`,
        [workspaceId, input.stageId, dealId],
      );
      const order = siblings.rows.map((row) => row.id);
      let index = order.length;
      if (input.beforeId) {
        index = order.indexOf(input.beforeId);
        if (index < 0)
          throw new ApiError(
            400,
            "VALIDATION",
            "The deal to insert before is no longer in that stage.",
          );
      }
      order.splice(index, 0, dealId);
      await client.query(
        `update public.deals d set position = v.position
         from unnest($1::uuid[], $2::int[]) as v(id, position)
         where d.workspace_id = $3 and d.id = v.id and d.id <> $4
           and d.position is distinct from v.position`,
        [order, order.map((_, position) => position), workspaceId, dealId],
      );
      await client.query(
        "update public.deals set stage_id = $3, position = $4 where workspace_id = $1 and id = $2",
        [workspaceId, dealId, input.stageId, index],
      );
      const fromStage = found.rows[0]!.stage_id;
      if (fromStage !== input.stageId) {
        const stages = await client.query<{
          id: string;
          name: string;
          kind: string;
        }>(
          "select id, name, kind from public.pipeline_stages where workspace_id = $1 and id = any($2::uuid[])",
          [workspaceId, [fromStage, input.stageId]],
        );
        const named = (id: string) =>
          stages.rows.find((stage) => stage.id === id);
        await recordActivity(
          client,
          workspaceId,
          member.userId,
          { type: "deal", id: dealId },
          "stage_changed",
          {
            from: named(fromStage)?.name ?? null,
            to: named(input.stageId)?.name ?? null,
            toKind: named(input.stageId)?.kind ?? null,
          },
        );
      }
      return readDeal(client, workspaceId, dealId);
    }),
  );
}
