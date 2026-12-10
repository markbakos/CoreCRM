import type { FastifyInstance } from "fastify";
import { taskBucket } from "./tasks.js";
import type { WorkspaceAccess } from "./roles.js";

// What one person should look at today, in one request.
export function registerHomeRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  app.get<{ Params: { workspaceId: string } }>(
    "/api/workspaces/:workspaceId/home",
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        const workspaceId = request.params.workspaceId;
        const counts = await client.query<{ bucket: string; count: number }>(
          `select ${taskBucket("t", "w")} as bucket, count(*)::int as count
           from public.tasks t join public.workspaces w on w.id = t.workspace_id
           where t.workspace_id = $1 and t.assignee_id = $2
             and t.completed_at is null and t.archived_at is null
           group by 1`,
          [workspaceId, member.userId],
        );
        const withoutTask = await client.query(
          `select d.id, d.title, c.name as "companyName", d.amount_minor::float8 as "amountMinor",
             d.currency, s.name as "stageName"
           from public.deals d
           join public.pipeline_stages s on s.workspace_id = d.workspace_id and s.id = d.stage_id
           left join public.companies c on c.workspace_id = d.workspace_id and c.id = d.company_id
           where d.workspace_id = $1 and d.owner_id = $2 and d.archived_at is null and s.kind = 'open'
             and not exists (select 1 from public.tasks t where t.workspace_id = d.workspace_id
               and t.deal_id = d.id and t.completed_at is null and t.archived_at is null)
           order by d.updated_at desc, d.id limit 20`,
          [workspaceId, member.userId],
        );
        const recent = await client.query(
          `select a.seq::float8 as seq, a.kind, a.payload, a.occurred_at as "occurredAt", u.name as "actorName",
             a.subject_type as "subjectType", a.subject_id as "subjectId",
             coalesce(c.name, k.name, d.title) as "subjectName"
           from public.activities a
           left join public.auth_users u on u.id = a.actor_id
           left join public.companies c on c.workspace_id = a.workspace_id and a.subject_type = 'company' and c.id = a.subject_id
           left join public.contacts k on k.workspace_id = a.workspace_id and a.subject_type = 'contact' and k.id = a.subject_id
           left join public.deals d on d.workspace_id = a.workspace_id and a.subject_type = 'deal' and d.id = a.subject_id
           where a.workspace_id = $1 and a.actor_id is distinct from $2 and a.kind <> 'note_edited'
             and a.occurred_at > statement_timestamp() - interval '7 days'
           order by a.seq desc limit 15`,
          [workspaceId, member.userId],
        );
        const count = (bucket: string) =>
          counts.rows.find((row) => row.bucket === bucket)?.count ?? 0;
        return {
          counts: {
            overdue: count("overdue"),
            today: count("today"),
            upcoming: count("upcoming"),
          },
          dealsWithoutTask: withoutTask.rows,
          recent: recent.rows,
        };
      }),
  );
}
