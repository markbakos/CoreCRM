import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ApiError } from "./http-errors.js";
import type { WorkspaceAccess } from "./roles.js";

const maxDays = 62;
const query = z.strictObject({
  from: z.iso.date(),
  to: z.iso.date(),
  who: z.enum(["me", "all"]).default("me"),
});

/** Tasks and deal close dates inside a date range, for the calendar. */
export function registerCalendarRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  app.get<{ Params: { workspaceId: string }; Querystring: unknown }>(
    "/api/workspaces/:workspaceId/calendar",
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        const input = query.parse(request.query);
        const span =
          (Date.parse(input.to) - Date.parse(input.from)) / 86_400_000;
        if (span < 0 || span > maxDays)
          throw new ApiError(
            400,
            "VALIDATION",
            `Ask for at most ${maxDays} days at a time.`,
          );
        const person = input.who === "me" ? member.userId : null;
        const workspaceId = request.params.workspaceId;
        const tasks = await client.query(
          `select t.id, t.title, t.due_on::text as "dueOn", to_char(t.due_time, 'HH24:MI') as "dueTime",
                  t.completed_at as "completedAt", t.assignee_id as "assigneeId", au.name as "assigneeName",
                  t.company_id as "companyId", t.contact_id as "contactId", t.deal_id as "dealId", t.version
           from public.tasks t left join public.auth_users au on au.id = t.assignee_id
           where t.workspace_id = $1 and t.archived_at is null and t.due_on between $2 and $3
             and ($4::text is null or t.assignee_id = $4)
           order by t.due_on, t.due_time nulls first, t.id limit 1000`,
          [workspaceId, input.from, input.to, person],
        );
        const deals = await client.query(
          `select d.id, d.title, d.expected_close_on::text as "expectedCloseOn", d.owner_id as "ownerId",
                  d.amount_minor as "amountMinor", d.currency
           from public.deals d
           join public.pipeline_stages s on s.workspace_id = d.workspace_id and s.pipeline_id = d.pipeline_id and s.id = d.stage_id
           where d.workspace_id = $1 and d.archived_at is null and s.kind = 'open'
             and d.expected_close_on between $2 and $3 and ($4::text is null or d.owner_id = $4)
           order by d.expected_close_on, d.id limit 1000`,
          [workspaceId, input.from, input.to, person],
        );
        return { tasks: tasks.rows, deals: deals.rows };
      }),
  );
}
