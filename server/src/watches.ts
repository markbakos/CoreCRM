import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import { z } from "zod";
import type { SubjectType } from "./activities.js";
import { ApiError } from "./http-errors.js";
import { nameOf, notify } from "./notifications.js";
import type { WorkspaceAccess } from "./roles.js";

type Subject = { type: SubjectType; id: string };
// Kept here, not imported, so this module and activities.ts never import each other.
const tables = { company: "companies", contact: "contacts", deal: "deals" };
const nameColumn = { company: "name", contact: "name", deal: "title" };

/** What a watcher hears about, and how it reads: "<name> <phrase> <record>". */
const watchedEvents: Record<string, string> = {
  note_added: "added a note to",
  stage_changed: "moved",
  owner_changed: "changed the owner of",
};
export const isWatchedEvent = (kind: string) => kind in watchedEvents;

/** Notifies everyone watching a record about a change someone else made. */
export async function notifyWatchers(
  client: PoolClient,
  workspaceId: string,
  actorId: string | null,
  subject: Subject,
  kind: string,
  payload: Record<string, unknown>,
) {
  const phrase = watchedEvents[kind];
  if (!phrase) return;
  const skip = new Set<string>([
    actorId ?? "",
    ...(Array.isArray(payload.mentions) ? (payload.mentions as string[]) : []),
  ]);
  const watchers = await client.query<{ user_id: string }>(
    "select user_id from public.watches where workspace_id = $1 and subject_type = $2 and subject_id = $3",
    [workspaceId, subject.type, subject.id],
  );
  const people = watchers.rows
    .map((r) => r.user_id)
    .filter((id) => !skip.has(id));
  if (!people.length) return;
  const record = await client.query<{ name: string }>(
    `select ${nameColumn[subject.type]} as name from public.${tables[subject.type]} where workspace_id = $1 and id = $2`,
    [workspaceId, subject.id],
  );
  const actor = actorId ? await nameOf(client, actorId) : "Someone";
  const what = `${actor} ${phrase} ${record.rows[0]?.name ?? "a record"}`;
  for (const userId of people)
    await notify(client, {
      workspaceId,
      userId,
      kind: "watched",
      title: what,
      subject,
      ...(typeof payload.noteId === "string"
        ? { dedupeKey: `watch:${payload.noteId}:${userId}` }
        : {}),
    });
}

/**
 * The people a note names, checked against the workspace's members. Anyone who is not a member is refused
 * rather than dropped, so a mention never silently goes nowhere.
 */
export async function checkMentions(
  client: PoolClient,
  workspaceId: string,
  authorId: string,
  mentions: string[],
) {
  const unique = [...new Set(mentions)].filter((id) => id !== authorId);
  if (!unique.length) return [];
  const found = await client.query<{ user_id: string }>(
    "select user_id from public.workspace_members where workspace_id = $1 and user_id = any($2::text[])",
    [workspaceId, unique],
  );
  if (found.rowCount !== unique.length)
    throw new ApiError(
      400,
      "VALIDATION",
      "You can only mention people in this workspace.",
    );
  return unique;
}

/** Tells each person a note mentions, except those who were already told about this note. */
export async function notifyMentions(
  client: PoolClient,
  workspaceId: string,
  authorId: string,
  subject: Subject,
  noteId: string,
  body: string,
  people: string[],
) {
  const actor = await nameOf(client, authorId);
  for (const userId of people)
    await notify(client, {
      workspaceId,
      userId,
      kind: "mentioned",
      title: `${actor} mentioned you`,
      body: body.slice(0, 300),
      subject,
      dedupeKey: `mention:${noteId}:${userId}`,
    });
}

/** Following a record: `GET` says whether you do, `PUT` starts or stops. */
export function registerWatchRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const path = "/api/workspaces/:workspaceId/records/:type/:recordId/watch";
  type P = { Params: { workspaceId: string; type: string; recordId: string } };
  const subjectOf = (params: P["Params"]) => ({
    type: z
      .enum(["company", "contact", "deal"])
      .parse(params.type) as SubjectType,
    id: z.uuid().parse(params.recordId),
  });

  app.get<P>(path, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const subject = subjectOf(request.params);
      const found = await client.query(
        "select 1 from public.watches where user_id = $1 and subject_type = $2 and subject_id = $3 and workspace_id = $4",
        [member.userId, subject.type, subject.id, request.params.workspaceId],
      );
      const count = await client.query<{ n: number }>(
        "select count(*)::int as n from public.watches where workspace_id = $1 and subject_type = $2 and subject_id = $3",
        [request.params.workspaceId, subject.type, subject.id],
      );
      return { watching: found.rowCount === 1, watchers: count.rows[0]!.n };
    }),
  );

  app.put<P>(path, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const workspaceId = request.params.workspaceId;
      const subject = subjectOf(request.params);
      const { watching } = z
        .strictObject({ watching: z.boolean() })
        .parse(request.body);
      if (watching) {
        const exists = await client.query(
          `select 1 from public.${tables[subject.type]} where workspace_id = $1 and id = $2`,
          [workspaceId, subject.id],
        );
        if (!exists.rowCount)
          throw new ApiError(404, "NOT_FOUND", "Record not found.");
        await client.query(
          `insert into public.watches (workspace_id, user_id, subject_type, subject_id) values ($1, $2, $3, $4)
           on conflict do nothing`,
          [workspaceId, member.userId, subject.type, subject.id],
        );
      } else
        await client.query(
          "delete from public.watches where workspace_id = $1 and user_id = $2 and subject_type = $3 and subject_id = $4",
          [workspaceId, member.userId, subject.type, subject.id],
        );
      return { watching };
    }),
  );
}
