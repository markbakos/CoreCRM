import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  assertRecordExists,
  recordActivity,
  subjectType,
  type SubjectType,
} from "./activities.js";
import { ApiError } from "./http-errors.js";
import { checkMentions, notifyMentions } from "./watches.js";
import type { WorkspaceAccess } from "./roles.js";

const noteText = z
  .string()
  .max(5000)
  .refine((value) => value.trim() !== "");
const createNote = z.strictObject({
  kind: z.enum(["note", "call", "meeting"]),
  body: noteText,
  mentions: z.array(z.string().min(1).max(100)).max(20).default([]),
});
const updateNote = z
  .strictObject({
    body: noteText.optional(),
    pinned: z.boolean().optional(),
    mentions: z.array(z.string().min(1).max(100)).max(20).optional(),
  })
  .refine((value) => value.body !== undefined || value.pinned !== undefined);
const timelineQuery = z.strictObject({
  filter: z.enum(["all", "notes", "tasks", "changes"]).default("all"),
  after: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

const noteSelect = `n.id, n.kind, n.body, n.pinned, n.mentions, n.author_id as "authorId", u.name as "authorName",
  n.created_at as "createdAt", n.edited_at as "editedAt"`;

export function registerTimelineRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const base = "/api/workspaces/:workspaceId";
  type RecordParams = {
    Params: { workspaceId: string; type: string; recordId: string };
  };
  type NoteParams = { Params: { workspaceId: string; noteId: string } };
  const subjectOf = (params: RecordParams["Params"]) => ({
    type: subjectType.parse(params.type) as SubjectType,
    id: z.uuid().parse(params.recordId),
  });

  app.get<RecordParams & { Querystring: unknown }>(
    `${base}/records/:type/:recordId/timeline`,
    async (request) =>
      access(request, request.params.workspaceId, async (client) => {
        const workspaceId = request.params.workspaceId;
        const subject = subjectOf(request.params);
        const query = timelineQuery.parse(request.query);
        await assertRecordExists(client, workspaceId, subject.type, subject.id);
        const kindFilter = {
          all: "true",
          notes: "a.kind = 'note_added'",
          tasks: "a.kind like 'task\\_%'",
          changes:
            "a.kind not in ('note_added') and a.kind not like 'task\\_%'",
        }[query.filter];
        // A record that absorbed duplicates also shows what happened to them.
        const merged = await client.query<{ merged_id: string }>(
          `with recursive chain(merged_id) as (
             select merged_id from public.merges
               where workspace_id = $1 and entity = $3 and survivor_id = $2 and undone_at is null
             union
             select m.merged_id from public.merges m join chain c on m.survivor_id = c.merged_id
               where m.workspace_id = $1 and m.entity = $3 and m.undone_at is null
           ) select merged_id from chain`,
          [workspaceId, subject.id, subject.type],
        );
        const subjectIds = [
          subject.id,
          ...merged.rows.map((row) => row.merged_id),
        ];
        // Pinned notes stay on top, so the first page carries them separately.
        const result = await client.query(
          `select a.seq::float8 as seq, a.id, a.kind, a.payload, a.occurred_at as "occurredAt",
             a.actor_id as "actorId", actor.name as "actorName",
             case when n.id is null then null else json_build_object(
               'id', n.id, 'kind', n.kind, 'body', n.body, 'pinned', n.pinned,
               'authorId', n.author_id, 'editedAt', n.edited_at) end as note
           from public.activities a
           left join public.auth_users actor on actor.id = a.actor_id
           left join public.notes n on n.workspace_id = a.workspace_id
             and a.kind = 'note_added' and n.id = (a.payload->>'noteId')::uuid
           where a.workspace_id = $1 and a.subject_type = $2 and a.subject_id = any($3::uuid[])
             and a.kind <> 'note_edited' and (n.id is null or not n.pinned)
             and ${kindFilter} and ($4::bigint is null or a.seq < $4)
           order by a.seq desc limit $5`,
          [
            workspaceId,
            subject.type,
            subjectIds,
            query.after ?? null,
            query.limit + 1,
          ],
        );
        const items = result.rows.slice(0, query.limit);
        const pinned = query.after
          ? []
          : (
              await client.query(
                `select ${noteSelect} from public.notes n
                 join public.auth_users u on u.id = n.author_id
                 where n.workspace_id = $1 and n.subject_type = $2 and n.subject_id = $3 and n.pinned
                 order by n.created_at desc`,
                [workspaceId, subject.type, subject.id],
              )
            ).rows;
        return {
          pinned,
          items,
          nextCursor:
            result.rows.length > query.limit
              ? (items.at(-1)?.seq ?? null)
              : null,
        };
      }),
  );

  app.post<RecordParams>(
    `${base}/records/:type/:recordId/notes`,
    async (request, reply) => {
      const note = await access(
        request,
        request.params.workspaceId,
        async (client, member) => {
          const workspaceId = request.params.workspaceId;
          const subject = subjectOf(request.params);
          const input = createNote.parse(request.body);
          await assertRecordExists(
            client,
            workspaceId,
            subject.type,
            subject.id,
          );
          const mentions = await checkMentions(
            client,
            workspaceId,
            member.userId,
            input.mentions,
          );
          const created = await client.query<{ id: string }>(
            `insert into public.notes (workspace_id, subject_type, subject_id, kind, body, author_id, mentions)
             values ($1, $2, $3, $4, $5, $6, $7) returning id`,
            [
              workspaceId,
              subject.type,
              subject.id,
              input.kind,
              input.body.trim(),
              member.userId,
              mentions,
            ],
          );
          const id = created.rows[0]!.id;
          await notifyMentions(
            client,
            workspaceId,
            member.userId,
            subject,
            id,
            input.body.trim(),
            mentions,
          );
          await recordActivity(
            client,
            workspaceId,
            member.userId,
            subject,
            "note_added",
            { noteId: id, mentions },
          );
          return readNote(client, workspaceId, id);
        },
      );
      return reply.code(201).send(note);
    },
  );

  app.patch<NoteParams>(`${base}/notes/:noteId`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const workspaceId = request.params.workspaceId;
      const noteId = z.uuid().parse(request.params.noteId);
      const input = updateNote.parse(request.body);
      const current = await client.query<{
        author_id: string;
        body: string;
        subject_type: SubjectType;
        subject_id: string;
      }>(
        `select author_id, body, subject_type, subject_id from public.notes
         where workspace_id = $1 and id = $2 for update`,
        [workspaceId, noteId],
      );
      const note = current.rows[0];
      if (!note) throw new ApiError(404, "NOT_FOUND", "Note not found.");
      const body = input.body?.trim();
      if (input.mentions !== undefined && body === undefined)
        throw new ApiError(
          400,
          "VALIDATION",
          "Send the text with its mentions.",
        );
      if (body !== undefined && body !== note.body) {
        if (note.author_id !== member.userId && member.role === "member")
          throw new ApiError(
            403,
            "FORBIDDEN",
            "Only the author or an admin can edit this note.",
          );
        await client.query(
          "update public.notes set body = $3, edited_at = statement_timestamp() where workspace_id = $1 and id = $2",
          [workspaceId, noteId, body],
        );
        if (input.mentions !== undefined) {
          const mentions = await checkMentions(
            client,
            workspaceId,
            member.userId,
            input.mentions,
          );
          await client.query(
            "update public.notes set mentions = $3 where workspace_id = $1 and id = $2",
            [workspaceId, noteId, mentions],
          );
          // The notice is recorded once per person and note, so editing never tells anyone twice.
          await notifyMentions(
            client,
            workspaceId,
            member.userId,
            { type: note.subject_type, id: note.subject_id },
            noteId,
            body,
            mentions,
          );
        }
        await recordActivity(
          client,
          workspaceId,
          member.userId,
          { type: note.subject_type, id: note.subject_id },
          "note_edited",
          { noteId, previous: note.body },
        );
      }
      if (input.pinned !== undefined)
        await client.query(
          "update public.notes set pinned = $3 where workspace_id = $1 and id = $2",
          [workspaceId, noteId, input.pinned],
        );
      return readNote(client, workspaceId, noteId);
    }),
  );
}

async function readNote(
  client: Parameters<Parameters<WorkspaceAccess>[2]>[0],
  workspaceId: string,
  id: string,
) {
  const result = await client.query(
    `select ${noteSelect} from public.notes n join public.auth_users u on u.id = n.author_id
     where n.workspace_id = $1 and n.id = $2`,
    [workspaceId, id],
  );
  return result.rows[0];
}
