import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import { z } from "zod";
import { ApiError } from "./http-errors.js";
import { insertPipeline, type StageInput } from "./pipeline-defaults.js";
import { requireAdmin, type WorkspaceAccess } from "./roles.js";

const stageSchema = z.strictObject({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(60),
  kind: z.enum(["open", "won", "lost"]),
});
const stagesSchema = z
  .array(stageSchema)
  .min(1)
  .max(20)
  .superRefine((stages, context) => {
    if (!stages.some((stage) => stage.kind === "open"))
      context.addIssue({ code: "custom", message: "Keep an open stage." });
    const names = new Set(stages.map((stage) => stage.name.toLowerCase()));
    if (names.size !== stages.length)
      context.addIssue({ code: "custom", message: "Stage names must differ." });
    const ids = stages.flatMap((stage) => (stage.id ? [stage.id] : []));
    if (new Set(ids).size !== ids.length)
      context.addIssue({ code: "custom", message: "Duplicate stage." });
  });
const pipelineName = z.string().trim().min(1).max(100);
const stalledAfterDays = z.number().int().min(1).max(365).nullable();
const createSchema = z.strictObject({
  name: pipelineName,
  stages: stagesSchema.optional(),
});
const updateSchema = z.strictObject({
  name: pipelineName,
  stalledAfterDays: stalledAfterDays.optional(),
  archivedAt: z.iso.datetime({ offset: true }).nullable(),
  stages: stagesSchema,
  expectedVersion: z.number().int().positive().max(2_147_483_647),
});

const pipelineSelect = `p.id, p.name, p.position, p.archived_at as "archivedAt", p.stalled_after_days as "stalledAfterDays", p.version,
  coalesce((select json_agg(json_build_object('id', s.id, 'name', s.name, 'kind', s.kind, 'position', s.position)
    order by s.position, s.id) from public.pipeline_stages s
    where s.workspace_id = p.workspace_id and s.pipeline_id = p.id), '[]'::json) as stages`;

async function readPipeline(
  client: PoolClient,
  workspaceId: string,
  id: string,
) {
  const result = await client.query(
    `select ${pipelineSelect} from public.pipelines p where p.workspace_id = $1 and p.id = $2`,
    [workspaceId, id],
  );
  if (!result.rowCount)
    throw new ApiError(404, "NOT_FOUND", "Pipeline not found.");
  return result.rows[0];
}

export function registerPipelineRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const path = "/api/workspaces/:workspaceId/pipelines";
  type Params = { Params: { workspaceId: string; pipelineId: string } };

  app.get<{ Params: { workspaceId: string }; Querystring: unknown }>(
    path,
    async (request) =>
      access(request, request.params.workspaceId, async (client) => {
        const { archived } = z
          .strictObject({
            archived: z.enum(["exclude", "include"]).default("exclude"),
          })
          .parse(request.query);
        const result = await client.query(
          `select ${pipelineSelect} from public.pipelines p
           where p.workspace_id = $1 and ($2 = 'include' or p.archived_at is null)
           order by p.position, p.id`,
          [request.params.workspaceId, archived],
        );
        return { items: result.rows };
      }),
  );

  app.post<{ Params: { workspaceId: string } }>(
    path,
    async (request, reply) => {
      const pipeline = await access(
        request,
        request.params.workspaceId,
        async (client, member) => {
          requireAdmin(member);
          const input = createSchema.parse(request.body);
          const stages: StageInput[] | undefined = input.stages?.map(
            (stage) => ({
              name: stage.name,
              kind: stage.kind,
            }),
          );
          const id = await insertPipeline(
            client,
            request.params.workspaceId,
            input.name,
            stages,
          );
          return readPipeline(client, request.params.workspaceId, id);
        },
      );
      return reply.code(201).send(pipeline);
    },
  );

  app.put<Params>(`${path}/:pipelineId`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      requireAdmin(member);
      const workspaceId = request.params.workspaceId;
      const pipelineId = z.uuid().parse(request.params.pipelineId);
      const input = updateSchema.parse(request.body);
      const locked = await client.query<{ version: number }>(
        "select version from public.pipelines where workspace_id = $1 and id = $2 for update",
        [workspaceId, pipelineId],
      );
      if (!locked.rowCount)
        throw new ApiError(404, "NOT_FOUND", "Pipeline not found.");
      if (locked.rows[0]?.version !== input.expectedVersion)
        throw new ApiError(
          409,
          "CONFLICT",
          "This pipeline changed. Reload it and try again.",
        );
      if (input.archivedAt) {
        const others = await client.query(
          `select 1 from public.pipelines
           where workspace_id = $1 and id <> $2 and archived_at is null`,
          [workspaceId, pipelineId],
        );
        if (!others.rowCount)
          throw new ApiError(
            409,
            "CONFLICT",
            "Keep at least one active pipeline.",
          );
      }
      const existing = await client.query<{ id: string }>(
        "select id from public.pipeline_stages where workspace_id = $1 and pipeline_id = $2",
        [workspaceId, pipelineId],
      );
      const known = new Set(existing.rows.map((row) => row.id));
      const kept = new Set<string>();
      for (const stage of input.stages) {
        if (stage.id) {
          if (!known.has(stage.id))
            throw new ApiError(400, "VALIDATION", "Unknown stage.");
          kept.add(stage.id);
        }
      }
      const removed = [...known].filter((id) => !kept.has(id));
      if (removed.length) {
        const inUse = await client.query(
          `select 1 from public.deals where workspace_id = $1 and pipeline_id = $2
           and stage_id = any($3::uuid[]) limit 1`,
          [workspaceId, pipelineId, removed],
        );
        if (inUse.rowCount)
          throw new ApiError(
            409,
            "CONFLICT",
            "A removed stage still has deals. Move them to another stage first.",
          );
        await client.query(
          "delete from public.pipeline_stages where workspace_id = $1 and pipeline_id = $2 and id = any($3::uuid[])",
          [workspaceId, pipelineId, removed],
        );
      }
      for (const [index, stage] of input.stages.entries()) {
        if (stage.id)
          await client.query(
            `update public.pipeline_stages set name = $4, kind = $5, position = $6
             where workspace_id = $1 and pipeline_id = $2 and id = $3`,
            [workspaceId, pipelineId, stage.id, stage.name, stage.kind, index],
          );
        else
          await client.query(
            `insert into public.pipeline_stages (workspace_id, pipeline_id, name, kind, position)
             values ($1, $2, $3, $4, $5)`,
            [workspaceId, pipelineId, stage.name, stage.kind, index],
          );
      }
      await client.query(
        `update public.pipelines set name = $3, archived_at = $4, version = version + 1,
           stalled_after_days = case when $5 then $6 else stalled_after_days end
         where workspace_id = $1 and id = $2`,
        [
          workspaceId,
          pipelineId,
          input.name,
          input.archivedAt,
          input.stalledAfterDays !== undefined,
          input.stalledAfterDays ?? null,
        ],
      );
      return readPipeline(client, workspaceId, pipelineId);
    }),
  );
}
