import type { PoolClient } from "pg";
import { enqueueJob } from "./jobs.js";

// Kept apart from the sender: this part also runs in the browser-only edition, which has no network access to speak of.
type Db = Pick<PoolClient, "query">;

/** Queues one delivery per webhook that wants this change, inside the transaction that made it. */
export async function queueWebhookEvents(
  client: Db,
  event: {
    id: string;
    workspaceId: string;
    kind: string;
    actorId: string | null;
    subject: { type: string; id: string };
    payload: Record<string, unknown>;
    viaApiKey: boolean;
  },
) {
  const body = {
    id: event.id,
    type: event.kind,
    occurredAt: new Date().toISOString(),
    workspaceId: event.workspaceId,
    actorId: event.actorId,
    viaApiKey: event.viaApiKey,
    subject: event.subject,
    data: event.payload,
  };
  const made = await client.query<{ id: string }>(
    `insert into public.webhook_deliveries (webhook_id, workspace_id, event_id, kind, event)
     select w.id, w.workspace_id, $3, $2, $4 from public.webhooks w
     where w.workspace_id = $1 and w.active and ('*' = any(w.events) or $2 = any(w.events))
     returning id`,
    [event.workspaceId, event.kind, event.id, JSON.stringify(body)],
  );
  for (const row of made.rows)
    await enqueueJob(client as never, {
      kind: "webhook.deliver",
      workspaceId: event.workspaceId,
      payload: { deliveryId: row.id },
      dedupeKey: `webhook:${row.id}:first`,
      maxAttempts: 6,
    });
}
