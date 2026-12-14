import type { PoolClient } from "pg";
import { z } from "zod";
import { ApiError } from "./http-errors.js";
import { isWatchedEvent, notifyWatchers } from "./watches.js";
import { queueWebhookEvents } from "./webhook-events.js";

// The three kinds of record a timeline, note or task can belong to.
export const subjectTypes = ["company", "contact", "deal"] as const;
export type SubjectType = (typeof subjectTypes)[number];
export const subjectType = z.enum(subjectTypes);
export const subjectTable = {
  company: "companies",
  contact: "contacts",
  deal: "deals",
} as const satisfies Record<SubjectType, string>;

// Written by the server in the same transaction as the change it describes. The application
// can only add rows; nothing edits or removes history.
export async function recordActivity(
  client: PoolClient,
  workspaceId: string,
  actorId: string | null,
  subject: { type: SubjectType; id: string },
  kind: string,
  payload: Record<string, unknown> = {},
) {
  const inserted = await client.query<{
    id: string;
    api_key_id: string | null;
  }>(
    // A request made with an API key says which one (set by the key's access check; empty otherwise).
    `insert into public.activities (workspace_id, actor_id, subject_type, subject_id, kind, payload, api_key_id)
     values ($1, $2, $3, $4, $5, $6, nullif(current_setting('corecrm.api_key_id', true), '')::uuid)
     returning id, api_key_id`,
    [
      workspaceId,
      actorId,
      subject.type,
      subject.id,
      kind,
      JSON.stringify(payload),
    ],
  );
  await queueWebhookEvents(client, {
    id: inserted.rows[0]!.id,
    workspaceId,
    kind,
    actorId,
    subject,
    payload,
    viaApiKey: inserted.rows[0]!.api_key_id !== null,
  });
  if (isWatchedEvent(kind))
    await notifyWatchers(client, workspaceId, actorId, subject, kind, payload);
}

export async function assertRecordExists(
  client: PoolClient,
  workspaceId: string,
  type: SubjectType,
  id: string,
) {
  const found = await client.query(
    `select 1 from public.${subjectTable[type]} where workspace_id = $1 and id = $2`,
    [workspaceId, id],
  );
  if (!found.rowCount)
    throw new ApiError(404, "NOT_FOUND", "Record not found.");
}

// Archive and restore are the same for every kind of record.
export async function recordArchiveChange(
  client: PoolClient,
  workspaceId: string,
  actorId: string,
  subject: { type: SubjectType; id: string },
  before: Date | string | null,
  after: Date | string | null,
) {
  if (!before === !after) return;
  await recordActivity(
    client,
    workspaceId,
    actorId,
    subject,
    after ? "archived" : "restored",
  );
}

export async function memberNames(
  client: PoolClient,
  ids: (string | null)[],
): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
  if (!wanted.length) return new Map();
  const result = await client.query<{ id: string; name: string }>(
    "select id, name from public.auth_users where id = any($1::text[])",
    [wanted],
  );
  return new Map(result.rows.map((row) => [row.id, row.name]));
}
