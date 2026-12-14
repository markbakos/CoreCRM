import { createHmac, randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import { recordAudit } from "./audit.js";
import { ApiError } from "./http-errors.js";
import { enqueueJob, type JobHandler } from "./jobs.js";
export { queueWebhookEvents } from "./webhook-events.js";
import { requireAdmin, type WorkspaceAccess } from "./roles.js";
import { checkTarget, postJson } from "./webhook-fetch.js";

const maxWebhooks = 20;
const disableAfterFailures = 10;
const keepDeliveryDays = 30;
export const allowPrivateTargets = () =>
  process.env.WEBHOOKS_ALLOW_PRIVATE === "1";

const sign = (secret: string, timestamp: number, body: string) =>
  createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");

/** Sends one queued delivery. Anything but a 2xx answer fails the job, and the job queue retries with backoff. */
export const webhookDeliveryHandler =
  (pool: Pool, options: { allowPrivate?: boolean } = {}): JobHandler =>
  async (job) => {
    const allowPrivate = options.allowPrivate ?? allowPrivateTargets();
    const found = await pool.query<{
      id: string;
      webhook_id: string;
      kind: string;
      event: Record<string, unknown>;
      status: string;
      url: string;
      secret: string;
      active: boolean;
    }>(
      `select d.id, d.webhook_id, d.kind, d.event, d.status, w.url, w.secret, w.active
       from public.webhook_deliveries d join public.webhooks w on w.id = d.webhook_id where d.id = $1`,
      [job.payload.deliveryId],
    );
    const row = found.rows[0];
    if (!row || row.status === "success" || row.status === "cancelled") return;
    if (!row.active) {
      await pool.query(
        "update public.webhook_deliveries set status = 'cancelled' where id = $1",
        [row.id],
      );
      return;
    }
    const body = JSON.stringify(row.event);
    const timestamp = Math.floor(Date.now() / 1000);
    let status: number | null = null;
    let problem: string | null = null;
    const target = checkTarget(row.url, allowPrivate);
    if (!target.ok) problem = target.reason;
    else
      try {
        status = (
          await postJson(
            target.url,
            body,
            {
              "content-type": "application/json",
              "user-agent": "CoreCRM-Webhooks/1",
              "corecrm-event": row.kind,
              "corecrm-delivery": row.id,
              "corecrm-signature": `t=${timestamp},v1=${sign(row.secret, timestamp, body)}`,
            },
            { allowPrivate },
          )
        ).status;
        if (status < 200 || status >= 300)
          problem = `The receiver answered ${status}.`;
      } catch (error) {
        problem = (
          error instanceof Error ? error.message : "Could not connect."
        ).slice(0, 300);
      }
    const final = job.attempt >= job.maxAttempts;
    await pool.query(
      `update public.webhook_deliveries set attempts = $2, response_status = $3, error = $4,
         status = case when $4::text is null then 'success' when $5 then 'failed' else 'pending' end,
         delivered_at = case when $4::text is null then statement_timestamp() else delivered_at end
       where id = $1`,
      [row.id, job.attempt, status, problem, final],
    );
    if (!problem) {
      await pool.query(
        "update public.webhooks set consecutive_failures = 0 where id = $1 and consecutive_failures <> 0",
        [row.webhook_id],
      );
      return;
    }
    if (final)
      await pool.query(
        `update public.webhooks set consecutive_failures = consecutive_failures + 1,
           active = active and consecutive_failures + 1 < $2,
           disabled_reason = case when active and consecutive_failures + 1 >= $2
             then 'Switched off after ' || $2 || ' deliveries in a row failed.' else disabled_reason end
         where id = $1`,
        [row.webhook_id, disableAfterFailures],
      );
    throw new Error(problem);
  };

export const cleanOldDeliveries = (pool: Pool) =>
  pool.query(
    "delete from public.webhook_deliveries where created_at < statement_timestamp() - $1 * interval '1 day'",
    [keepDeliveryDays],
  );

/** What a webhook can subscribe to: the kinds of change the timeline records. */
export const webhookEvents = [
  { id: "created", label: "A company, contact or deal was created" },
  { id: "field_changed", label: "A field changed" },
  { id: "amount_changed", label: "A deal's amount changed" },
  { id: "stage_changed", label: "A deal moved to another stage" },
  { id: "owner_changed", label: "The owner changed" },
  { id: "note_added", label: "A note was added" },
  { id: "note_edited", label: "A note was edited" },
  { id: "task_created", label: "A task was created" },
  { id: "task_completed", label: "A task was completed" },
  { id: "task_reopened", label: "A task was reopened" },
  { id: "archived", label: "A record was archived" },
  { id: "restored", label: "A record was restored" },
  { id: "merged", label: "Records were merged" },
  { id: "merged_into", label: "A record was merged into another" },
  { id: "merge_undone", label: "A merge was undone" },
] as const;
const eventName = z.enum([
  "*",
  ...(webhookEvents.map((event) => event.id) as [string, ...string[]]),
]);
const urlField = z.string().trim().min(1).max(2000);
const createSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  url: urlField,
  events: z.array(eventName).min(1).max(60).default(["*"]),
});
const updateSchema = z.strictObject({
  name: z.string().trim().min(1).max(80).optional(),
  url: urlField.optional(),
  events: z.array(eventName).min(1).max(60).optional(),
  active: z.boolean().optional(),
});

const columns = `id, name, url, events, active, disabled_reason as "disabledReason",
  consecutive_failures as "consecutiveFailures", created_at as "createdAt"`;

function checkUrl(text: string) {
  const check = checkTarget(text, allowPrivateTargets());
  if (!check.ok) throw new ApiError(400, "VALIDATION", check.reason);
}

/** Managing webhooks and reading their delivery log. Owners and admins, signed in; never an API key. */
export function registerWebhookRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const base = "/api/workspaces/:workspaceId/webhooks";
  type P = {
    Params: { workspaceId: string; webhookId: string; deliveryId: string };
  };
  const admin = <T>(
    request: { params: { workspaceId: string } },
    work: Parameters<WorkspaceAccess>[2] extends infer W ? W : never,
  ) =>
    access(
      request as never,
      request.params.workspaceId,
      work as never,
    ) as Promise<T>;

  app.get<P>(`${base}/events`, async (request) =>
    admin(request, async (_client, member) => {
      requireAdmin(member);
      return { items: webhookEvents };
    }),
  );

  app.get<P>(base, async (request) =>
    admin(request, async (client, member) => {
      requireAdmin(member);
      const result = await client.query(
        `select ${columns} from public.webhooks where workspace_id = $1 order by created_at desc, id`,
        [request.params.workspaceId],
      );
      return { items: result.rows };
    }),
  );

  app.post<P>(base, async (request, reply) => {
    const created = await admin(request, async (client, member) => {
      requireAdmin(member);
      const input = createSchema.parse(request.body);
      checkUrl(input.url);
      const count = await client.query<{ n: number }>(
        "select count(*)::int as n from public.webhooks where workspace_id = $1",
        [request.params.workspaceId],
      );
      if (count.rows[0]!.n >= maxWebhooks)
        throw new ApiError(
          409,
          "LIMIT",
          `A workspace can have ${maxWebhooks} webhooks.`,
        );
      const secret = `whsec_${randomBytes(32).toString("base64url")}`;
      const result = await client.query(
        `insert into public.webhooks (workspace_id, name, url, secret, events, created_by)
         values ($1, $2, $3, $4, $5, $6) returning ${columns}`,
        [
          request.params.workspaceId,
          input.name,
          input.url,
          secret,
          [...new Set(input.events)],
          member.userId,
        ],
      );
      await recordAudit(
        client,
        request.params.workspaceId,
        member.userId,
        "webhook.created",
        input.name,
        { webhookId: result.rows[0].id, url: input.url, events: input.events },
      );
      // The signing secret is shown here once.
      return { ...result.rows[0], secret };
    });
    return reply.code(201).send(created);
  });

  app.patch<P>(`${base}/:webhookId`, async (request) =>
    admin(request, async (client, member) => {
      requireAdmin(member);
      const input = updateSchema.parse(request.body);
      if (input.url) checkUrl(input.url);
      const result = await client.query(
        `update public.webhooks set name = coalesce($3, name), url = coalesce($4, url),
           events = coalesce($5, events), active = coalesce($6, active),
           consecutive_failures = case when $6 then 0 else consecutive_failures end,
           disabled_reason = case when $6 then null else disabled_reason end
         where workspace_id = $1 and id = $2 returning ${columns}`,
        [
          request.params.workspaceId,
          z.uuid().parse(request.params.webhookId),
          input.name ?? null,
          input.url ?? null,
          input.events ? [...new Set(input.events)] : null,
          input.active ?? null,
        ],
      );
      if (!result.rowCount)
        throw new ApiError(404, "NOT_FOUND", "Webhook not found.");
      await recordAudit(
        client,
        request.params.workspaceId,
        member.userId,
        "webhook.updated",
        result.rows[0].name,
        { webhookId: result.rows[0].id, changed: Object.keys(input) },
      );
      return result.rows[0];
    }),
  );

  app.delete<P>(`${base}/:webhookId`, async (request, reply) => {
    await admin(request, async (client, member) => {
      requireAdmin(member);
      const result = await client.query(
        "delete from public.webhooks where workspace_id = $1 and id = $2 returning id, name",
        [request.params.workspaceId, z.uuid().parse(request.params.webhookId)],
      );
      if (!result.rowCount)
        throw new ApiError(404, "NOT_FOUND", "Webhook not found.");
      await recordAudit(
        client,
        request.params.workspaceId,
        member.userId,
        "webhook.deleted",
        result.rows[0].name,
        { webhookId: result.rows[0].id },
      );
    });
    return reply.code(204).send();
  });

  app.get<P>(`${base}/:webhookId/deliveries`, async (request) =>
    admin(request, async (client, member) => {
      requireAdmin(member);
      const result = await client.query(
        `select d.id, d.event_id as "eventId", d.kind, d.status, d.attempts, d.response_status as "responseStatus",
           d.error, d.created_at as "createdAt", d.delivered_at as "deliveredAt"
         from public.webhook_deliveries d
         where d.workspace_id = $1 and d.webhook_id = $2 order by d.created_at desc, d.id limit 100`,
        [request.params.workspaceId, z.uuid().parse(request.params.webhookId)],
      );
      return { items: result.rows };
    }),
  );

  // Sends the same event again, for a receiver that was down or had a bug.
  app.post<P>(
    `${base}/:webhookId/deliveries/:deliveryId/replay`,
    async (request, reply) => {
      const body = await admin(request, async (client, member) => {
        requireAdmin(member);
        const result = await client.query<{ id: string }>(
          `update public.webhook_deliveries set status = 'pending', attempts = 0, error = null, response_status = null
         where workspace_id = $1 and webhook_id = $2 and id = $3 returning id`,
          [
            request.params.workspaceId,
            z.uuid().parse(request.params.webhookId),
            z.uuid().parse(request.params.deliveryId),
          ],
        );
        if (!result.rowCount)
          throw new ApiError(404, "NOT_FOUND", "Delivery not found.");
        await enqueueJob(client as never, {
          kind: "webhook.deliver",
          workspaceId: request.params.workspaceId,
          payload: { deliveryId: result.rows[0]!.id },
          dedupeKey: `webhook:${result.rows[0]!.id}:replay:${randomUUID()}`,
          maxAttempts: 6,
        });
        await recordAudit(
          client,
          request.params.workspaceId,
          member.userId,
          "webhook.replayed",
          null,
          {
            webhookId: request.params.webhookId,
            deliveryId: request.params.deliveryId,
          },
        );
        return { queued: true };
      });
      return reply.code(202).send(body);
    },
  );

  // A sample event, so the receiver can be checked before anything real happens.
  app.post<P>(`${base}/:webhookId/test`, async (request, reply) => {
    const body = await admin(request, async (client, member) => {
      requireAdmin(member);
      const hook = await client.query<{ id: string }>(
        "select id from public.webhooks where workspace_id = $1 and id = $2",
        [request.params.workspaceId, z.uuid().parse(request.params.webhookId)],
      );
      if (!hook.rowCount)
        throw new ApiError(404, "NOT_FOUND", "Webhook not found.");
      const eventId = randomUUID();
      const event = {
        id: eventId,
        type: "webhook.test",
        occurredAt: new Date().toISOString(),
        workspaceId: request.params.workspaceId,
        actorId: member.userId,
        viaApiKey: false,
        subject: null,
        data: { message: "This is a test event from CoreCRM." },
      };
      const made = await client.query<{ id: string }>(
        `insert into public.webhook_deliveries (webhook_id, workspace_id, event_id, kind, event)
         values ($1, $2, $3, 'webhook.test', $4) returning id`,
        [
          hook.rows[0]!.id,
          request.params.workspaceId,
          eventId,
          JSON.stringify(event),
        ],
      );
      await enqueueJob(client as never, {
        kind: "webhook.deliver",
        workspaceId: request.params.workspaceId,
        payload: { deliveryId: made.rows[0]!.id },
        dedupeKey: `webhook:${made.rows[0]!.id}:first`,
        maxAttempts: 1,
      });
      return { deliveryId: made.rows[0]!.id };
    });
    return reply.code(202).send(body);
  });
}
