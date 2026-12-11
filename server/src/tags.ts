import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { assertRecordExists, subjectType } from "./activities.js";
import { ApiError } from "./http-errors.js";
import { requireAdmin, type WorkspaceAccess } from "./roles.js";

const tagColor = z.enum([
  "gray",
  "red",
  "orange",
  "yellow",
  "green",
  "teal",
  "blue",
  "purple",
]);
const tagName = z.string().trim().min(1).max(40);
const maxTags = 200;
export const maxTagsPerRecord = 20;

export function registerTagRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const base = "/api/workspaces/:workspaceId";
  type P = { workspaceId: string };

  app.get<{ Params: P }>(`${base}/tags`, async (request) =>
    access(request, request.params.workspaceId, async (client) => {
      const result = await client.query(
        `select t.id, t.name, t.color,
           (select count(*)::int from public.record_tags r where r.workspace_id = t.workspace_id and r.tag_id = t.id) as uses
         from public.tags t where t.workspace_id = $1 order by lower(t.name)`,
        [request.params.workspaceId],
      );
      return { items: result.rows };
    }),
  );

  // Anyone who can edit records can create a tag by using it; managing tags is for admins.
  app.post<{ Params: P }>(`${base}/tags`, async (request, reply) => {
    const tag = await access(
      request,
      request.params.workspaceId,
      async (client) => {
        const input = z
          .strictObject({ name: tagName, color: tagColor.default("gray") })
          .parse(request.body);
        const count = await client.query<{ n: number }>(
          "select count(*)::int as n from public.tags where workspace_id = $1",
          [request.params.workspaceId],
        );
        if (count.rows[0]!.n >= maxTags)
          throw new ApiError(
            409,
            "LIMIT",
            `A workspace can have ${maxTags} tags.`,
          );
        const result = await client.query(
          `insert into public.tags (workspace_id, name, color) values ($1, $2, $3)
         on conflict (workspace_id, lower(name)) do nothing
         returning id, name, color, 0 as uses`,
          [request.params.workspaceId, input.name, input.color],
        );
        if (result.rowCount) return result.rows[0];
        // Same name again: return the tag that exists so callers can just use it.
        const existing = await client.query(
          `select id, name, color, 0 as uses from public.tags where workspace_id = $1 and lower(name) = lower($2)`,
          [request.params.workspaceId, input.name],
        );
        return existing.rows[0];
      },
    );
    return reply.code(201).send(tag);
  });

  app.patch<{ Params: P & { tagId: string } }>(
    `${base}/tags/:tagId`,
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        requireAdmin(member);
        const input = z
          .strictObject({
            name: tagName.optional(),
            color: tagColor.optional(),
          })
          .parse(request.body);
        try {
          const result = await client.query(
            `update public.tags set name = coalesce($3, name), color = coalesce($4, color)
           where workspace_id = $1 and id = $2 returning id, name, color`,
            [
              request.params.workspaceId,
              z.uuid().parse(request.params.tagId),
              input.name ?? null,
              input.color ?? null,
            ],
          );
          if (!result.rowCount)
            throw new ApiError(404, "NOT_FOUND", "Tag not found.");
          return result.rows[0];
        } catch (error) {
          if ((error as { code?: string }).code === "23505")
            throw new ApiError(
              409,
              "CONFLICT",
              "A tag with that name already exists. Merge them instead.",
            );
          throw error;
        }
      }),
  );

  // Deleting a tag removes it from every record; merging moves its records to another tag.
  app.delete<{
    Params: P & { tagId: string };
    Querystring: { mergeInto?: string };
  }>(`${base}/tags/:tagId`, async (request, reply) =>
    access(request, request.params.workspaceId, async (client, member) => {
      requireAdmin(member);
      const workspaceId = request.params.workspaceId;
      const tagId = z.uuid().parse(request.params.tagId);
      const into = z.uuid().optional().parse(request.query.mergeInto);
      if (into === tagId)
        throw new ApiError(
          400,
          "VALIDATION",
          "Pick a different tag to merge into.",
        );
      if (into)
        await client.query(
          `insert into public.record_tags (workspace_id, tag_id, subject_type, subject_id)
             select workspace_id, $3, subject_type, subject_id from public.record_tags
             where workspace_id = $1 and tag_id = $2
             on conflict do nothing`,
          [workspaceId, tagId, into],
        );
      const deleted = await client.query(
        "delete from public.tags where workspace_id = $1 and id = $2",
        [workspaceId, tagId],
      );
      if (!deleted.rowCount)
        throw new ApiError(404, "NOT_FOUND", "Tag not found.");
      return undefined;
    }).then(() => reply.code(204).send()),
  );

  // Replace the tags of one record.
  app.put<{ Params: P & { type: string; recordId: string } }>(
    `${base}/records/:type/:recordId/tags`,
    async (request) =>
      access(request, request.params.workspaceId, async (client) => {
        const workspaceId = request.params.workspaceId;
        const type = subjectType.parse(request.params.type);
        const recordId = z.uuid().parse(request.params.recordId);
        const { tagIds } = z
          .strictObject({ tagIds: z.array(z.uuid()).max(maxTagsPerRecord) })
          .parse(request.body);
        await assertRecordExists(client, workspaceId, type, recordId);
        const ids = [...new Set(tagIds)];
        const found = await client.query(
          "select 1 from public.tags where workspace_id = $1 and id = any($2::uuid[])",
          [workspaceId, ids],
        );
        if (found.rowCount !== ids.length)
          throw new ApiError(
            400,
            "VALIDATION",
            "One of the tags no longer exists.",
          );
        await client.query(
          "delete from public.record_tags where workspace_id = $1 and subject_type = $2 and subject_id = $3 and tag_id <> all($4::uuid[])",
          [workspaceId, type, recordId, ids],
        );
        await client.query(
          `insert into public.record_tags (workspace_id, tag_id, subject_type, subject_id)
           select $1, t, $2, $3 from unnest($4::uuid[]) t on conflict do nothing`,
          [workspaceId, type, recordId, ids],
        );
        const result = await client.query(
          `select t.id, t.name, t.color from public.record_tags r
           join public.tags t on t.workspace_id = r.workspace_id and t.id = r.tag_id
           where r.workspace_id = $1 and r.subject_type = $2 and r.subject_id = $3 order by lower(t.name)`,
          [workspaceId, type, recordId],
        );
        return { items: result.rows };
      }),
  );
}
