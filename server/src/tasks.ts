import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import { z } from "zod";
import { recordActivity, type SubjectType } from "./activities.js";
import { nameOf, notify } from "./notifications.js";
import { ApiError } from "./http-errors.js";
import {
  continues,
  nextDue,
  recurrenceSchema,
  type Recurrence,
} from "./recurrence.js";
import { planReminder } from "./reminders.js";
import type { WorkspaceAccess } from "./roles.js";

const maxListed = 200;

// Where a task falls relative to now, in the workspace's own time zone. `w` is the workspaces row.
export function taskBucket(t: string, w: string) {
  const local = `(statement_timestamp() at time zone ${w}.time_zone)`;
  return `case
    when ${t}.completed_at is not null then 'done'
    when ${t}.due_on is null then 'none'
    when ${t}.due_on < ${local}::date
      or (${t}.due_on = ${local}::date and ${t}.due_time is not null and ${t}.due_time < ${local}::time) then 'overdue'
    when ${t}.due_on = ${local}::date then 'today'
    when ${t}.due_on <= ${local}::date + 7 then 'upcoming'
    else 'later' end`;
}

export const taskOrder = `t.due_on nulls last, t.due_time nulls last, t.created_at, t.id`;

const dueFields = {
  dueOn: z.iso.date().nullable(),
  dueTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable(),
};
const taskFields = {
  title: z.string().trim().min(1).max(200),
  assigneeId: z.string().min(1).max(100).nullable(),
  ...dueFields,
  remindBeforeMinutes: z
    .union([z.literal(0), z.literal(15), z.literal(60), z.literal(1440)])
    .nullable()
    .default(null),
  recurrence: recurrenceSchema.nullable().default(null),
};
const withTimeNeedsDate = (task: {
  dueOn: string | null;
  dueTime: string | null;
  remindBeforeMinutes: number | null;
  recurrence: Recurrence | null;
}) =>
  task.dueOn !== null ||
  (task.dueTime === null &&
    task.remindBeforeMinutes === null &&
    task.recurrence === null);
const createSchema = z
  .strictObject({
    ...taskFields,
    // Left out, a new task has no assignee and no date.
    assigneeId: taskFields.assigneeId.default(null),
    dueOn: dueFields.dueOn.default(null),
    dueTime: dueFields.dueTime.default(null),
    companyId: z.uuid().nullable().default(null),
    contactId: z.uuid().nullable().default(null),
    dealId: z.uuid().nullable().default(null),
    requestId: z.uuid().optional(),
  })
  .refine(withTimeNeedsDate)
  .refine(
    (task) =>
      [task.companyId, task.contactId, task.dealId].filter(Boolean).length <= 1,
  );
const updateSchema = z
  .strictObject({
    ...taskFields,
    expectedVersion: z.number().int().positive().max(2_147_483_647),
  })
  .refine(withTimeNeedsDate);
const listSchema = z.strictObject({
  assignee: z.string().max(100).optional(),
  status: z.enum(["open", "done", "all"]).default("open"),
  companyId: z.uuid().optional(),
  contactId: z.uuid().optional(),
  dealId: z.uuid().optional(),
});

const taskFrom = `public.tasks t
  join public.workspaces w on w.id = t.workspace_id
  left join public.auth_users au on au.id = t.assignee_id
  left join public.companies tc on tc.workspace_id = t.workspace_id and tc.id = t.company_id
  left join public.contacts tk on tk.workspace_id = t.workspace_id and tk.id = t.contact_id
  left join public.deals td on td.workspace_id = t.workspace_id and td.id = t.deal_id`;
const taskSelect = `t.id, t.title, t.assignee_id as "assigneeId", au.name as "assigneeName",
  t.due_on::text as "dueOn", to_char(t.due_time, 'HH24:MI') as "dueTime",
  t.completed_at as "completedAt", t.company_id as "companyId", t.contact_id as "contactId",
  t.deal_id as "dealId", t.remind_before_minutes as "remindBeforeMinutes",
  t.snoozed_until as "snoozedUntil", t.recurrence,
  coalesce(tc.name, tk.name, td.title) as "recordName",
  case when t.company_id is not null then 'company' when t.contact_id is not null then 'contact'
       when t.deal_id is not null then 'deal' end as "recordType",
  ${taskBucket("t", "w")} as bucket, t.version`;

async function readTask(client: PoolClient, workspaceId: string, id: string) {
  const result = await client.query(
    `select ${taskSelect} from ${taskFrom} where t.workspace_id = $1 and t.id = $2 and t.archived_at is null`,
    [workspaceId, id],
  );
  if (!result.rowCount) throw new ApiError(404, "NOT_FOUND", "Task not found.");
  return result.rows[0] as {
    id: string;
    title: string;
    companyId: string | null;
    contactId: string | null;
    dealId: string | null;
  };
}

function subjectOf(task: {
  companyId: string | null;
  contactId: string | null;
  dealId: string | null;
}): { type: SubjectType; id: string } | null {
  if (task.dealId) return { type: "deal", id: task.dealId };
  if (task.contactId) return { type: "contact", id: task.contactId };
  if (task.companyId) return { type: "company", id: task.companyId };
  return null;
}

/**
 * When a repeating task is completed, creates the next one. If the next date has already passed (the task was
 * finished late), it skips ahead to the first date that has not, so finishing a month-old daily task does not
 * produce thirty overdue copies.
 */
async function repeatTask(
  client: PoolClient,
  workspaceId: string,
  taskId: string,
) {
  const row = (
    await client.query<{
      due_on: string | null;
      recurrence: Recurrence | null;
      recur_count: number;
      today: string;
    }>(
      `select t.due_on::text, t.recurrence, t.recur_count,
              (statement_timestamp() at time zone coalesce(us.time_zone, w.time_zone))::date::text as today
       from public.tasks t join public.workspaces w on w.id = t.workspace_id
       left join public.user_settings us on us.workspace_id = t.workspace_id and us.user_id = coalesce(t.assignee_id, t.created_by)
       where t.workspace_id = $1 and t.id = $2`,
      [workspaceId, taskId],
    )
  ).rows[0];
  if (!row?.recurrence || !row.due_on) return;
  let next = nextDue(row.recurrence, row.due_on);
  let made = row.recur_count;
  // shortcut: stops after 1000 skips so a bad rule cannot loop; a task more than that many repeats late just gets the last date.
  for (let skips = 0; next < row.today && skips < 1000; skips++) {
    if (!continues(row.recurrence, made, next)) return;
    made += 1;
    next = nextDue(row.recurrence, next);
  }
  if (!continues(row.recurrence, made, next)) return;
  const created = await client.query<{ id: string }>(
    `insert into public.tasks (workspace_id, title, assignee_id, due_on, due_time, company_id, contact_id, deal_id,
       created_by, remind_before_minutes, recurrence, recur_count)
     select workspace_id, title, assignee_id, $3, due_time, company_id, contact_id, deal_id,
       created_by, remind_before_minutes, recurrence, $4
     from public.tasks where workspace_id = $1 and id = $2 returning id`,
    [workspaceId, taskId, next, made + 1],
  );
  await planReminder(client, workspaceId, created.rows[0]!.id);
}

export function registerTaskRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const path = "/api/workspaces/:workspaceId/tasks";
  type Params = { Params: { workspaceId: string; taskId: string } };

  app.get<{ Params: { workspaceId: string }; Querystring: unknown }>(
    path,
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        const filters = listSchema.parse(request.query);
        const assignee =
          filters.assignee === "me"
            ? member.userId
            : (filters.assignee ?? null);
        const result = await client.query(
          `select ${taskSelect} from ${taskFrom}
           where t.workspace_id = $1 and t.archived_at is null
             and ($2::text = 'all' or ($2 = 'open') = (t.completed_at is null))
             and ($3::text is null or ($3 = 'none' and t.assignee_id is null) or t.assignee_id = $3)
             and ($4::uuid is null or t.company_id = $4)
             and ($5::uuid is null or t.contact_id = $5)
             and ($6::uuid is null or t.deal_id = $6)
           order by ${filters.status === "done" ? "t.completed_at desc, t.id" : taskOrder}
           limit ${maxListed + 1}`,
          [
            request.params.workspaceId,
            filters.status,
            assignee,
            filters.companyId ?? null,
            filters.contactId ?? null,
            filters.dealId ?? null,
          ],
        );
        return {
          items: result.rows.slice(0, maxListed),
          truncated: result.rows.length > maxListed,
        };
      }),
  );

  app.get<Params>(`${path}/:taskId`, async (request) =>
    access(request, request.params.workspaceId, (client) =>
      readTask(
        client,
        request.params.workspaceId,
        z.uuid().parse(request.params.taskId),
      ),
    ),
  );

  app.post<{ Params: { workspaceId: string } }>(
    path,
    async (request, reply) => {
      const task = await access(
        request,
        request.params.workspaceId,
        async (client, member) => {
          const workspaceId = request.params.workspaceId;
          const input = createSchema.parse(request.body);
          const creationHash = createHash("sha256")
            .update(
              JSON.stringify([
                input.title,
                input.assigneeId,
                input.dueOn,
                input.dueTime,
                input.remindBeforeMinutes,
                input.recurrence,
                input.companyId,
                input.contactId,
                input.dealId,
              ]),
            )
            .digest("hex");
          const inserted = await client.query<{ id: string }>(
            `insert into public.tasks (workspace_id, creation_key, creation_hash, title, assignee_id,
             due_on, due_time, company_id, contact_id, deal_id, created_by, remind_before_minutes, recurrence)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           on conflict (workspace_id, creation_key) do nothing returning id`,
            [
              workspaceId,
              input.requestId ?? null,
              creationHash,
              input.title,
              input.assigneeId,
              input.dueOn,
              input.dueTime,
              input.companyId,
              input.contactId,
              input.dealId,
              member.userId,
              input.remindBeforeMinutes,
              input.recurrence,
            ],
          );
          let id = inserted.rows[0]?.id;
          if (id && input.assigneeId && input.assigneeId !== member.userId)
            await notify(client, {
              workspaceId,
              userId: input.assigneeId,
              kind: "task_assigned",
              title: `${await nameOf(client, member.userId)} gave you a task`,
              body: input.title,
              subject: { type: "task", id },
            });
          if (id) {
            await planReminder(client, workspaceId, id);
            const subject = subjectOf(input);
            if (subject)
              await recordActivity(
                client,
                workspaceId,
                member.userId,
                subject,
                "task_created",
                {
                  taskId: id,
                  title: input.title,
                },
              );
          } else {
            const replay = await client.query<{ id: string }>(
              `select id from public.tasks where workspace_id = $1 and creation_key = $2 and creation_hash = $3`,
              [workspaceId, input.requestId, creationHash],
            );
            id = replay.rows[0]?.id;
            if (!id)
              throw new ApiError(
                409,
                "CONFLICT",
                "This create request already saved different values. Reload before trying again.",
              );
          }
          return readTask(client, workspaceId, id);
        },
      );
      return reply.code(201).send(task);
    },
  );

  app.patch<Params>(`${path}/:taskId`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const workspaceId = request.params.workspaceId;
      const taskId = z.uuid().parse(request.params.taskId);
      const input = updateSchema.parse(request.body);
      const before = await client.query<{ assignee_id: string | null }>(
        "select assignee_id from public.tasks where workspace_id = $1 and id = $2",
        [workspaceId, taskId],
      );
      const result = await client.query(
        `update public.tasks set title = $4, assignee_id = $5, due_on = $6, due_time = $7,
           remind_before_minutes = $8, recurrence = $9, snoozed_until = null
         where workspace_id = $1 and id = $2 and version = $3 and archived_at is null returning id`,
        [
          workspaceId,
          taskId,
          input.expectedVersion,
          input.title,
          input.assigneeId,
          input.dueOn,
          input.dueTime,
          input.remindBeforeMinutes,
          input.recurrence,
        ],
      );
      if (result.rowCount) {
        await planReminder(client, workspaceId, taskId);
        if (
          input.assigneeId &&
          input.assigneeId !== member.userId &&
          input.assigneeId !== before.rows[0]?.assignee_id
        )
          await notify(client, {
            workspaceId,
            userId: input.assigneeId,
            kind: "task_assigned",
            title: `${await nameOf(client, member.userId)} gave you a task`,
            body: input.title,
            subject: { type: "task", id: taskId },
          });
        return readTask(client, workspaceId, taskId);
      }
      const existing = await readTask(client, workspaceId, taskId);
      if (existing)
        throw new ApiError(
          409,
          "CONFLICT",
          "Task has changed. Reload and try again.",
        );
    }),
  );

  for (const action of ["complete", "reopen"] as const) {
    app.post<Params>(`${path}/:taskId/${action}`, async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        const workspaceId = request.params.workspaceId;
        const taskId = z.uuid().parse(request.params.taskId);
        const before = await readTask(client, workspaceId, taskId);
        const changed = await client.query(
          action === "complete"
            ? `update public.tasks set completed_at = statement_timestamp(), completed_by = $3
               where workspace_id = $1 and id = $2 and completed_at is null returning id`
            : `update public.tasks set completed_at = null, completed_by = null
               where workspace_id = $1 and id = $2 and completed_at is not null returning id`,
          action === "complete"
            ? [workspaceId, taskId, member.userId]
            : [workspaceId, taskId],
        );
        if (changed.rowCount && action === "complete")
          await repeatTask(client, workspaceId, taskId);
        const subject = subjectOf(before);
        if (changed.rowCount && subject)
          await recordActivity(
            client,
            workspaceId,
            member.userId,
            subject,
            action === "complete" ? "task_completed" : "task_reopened",
            { taskId, title: before.title },
          );
        return readTask(client, workspaceId, taskId);
      }),
    );
  }

  // Moves a task to another day (and time) without touching anything else about it, so a calendar can reschedule safely.
  app.post<Params>(`${path}/:taskId/reschedule`, async (request) =>
    access(request, request.params.workspaceId, async (client) => {
      const workspaceId = request.params.workspaceId;
      const taskId = z.uuid().parse(request.params.taskId);
      const input = z
        .strictObject({
          dueOn: dueFields.dueOn.unwrap(),
          dueTime: dueFields.dueTime,
          expectedVersion: z.number().int().positive().max(2_147_483_647),
        })
        .parse(request.body);
      const result = await client.query(
        `update public.tasks set due_on = $4, due_time = $5, snoozed_until = null
         where workspace_id = $1 and id = $2 and version = $3 and archived_at is null returning id`,
        [
          workspaceId,
          taskId,
          input.expectedVersion,
          input.dueOn,
          input.dueTime,
        ],
      );
      if (!result.rowCount) {
        await readTask(client, workspaceId, taskId);
        throw new ApiError(
          409,
          "CONFLICT",
          "Task has changed. Reload and try again.",
        );
      }
      await planReminder(client, workspaceId, taskId);
      return readTask(client, workspaceId, taskId);
    }),
  );

  // Snoozing hides a due task's reminder until a later time; saving the task again clears it.
  app.post<Params>(`${path}/:taskId/snooze`, async (request) =>
    access(request, request.params.workspaceId, async (client) => {
      const workspaceId = request.params.workspaceId;
      const taskId = z.uuid().parse(request.params.taskId);
      const { until } = z
        .strictObject({ until: z.iso.datetime() })
        .parse(request.body);
      const at = new Date(until);
      if (
        at.getTime() <= Date.now() ||
        at.getTime() > Date.now() + 366 * 86_400_000
      )
        throw new ApiError(400, "VALIDATION", "Pick a time in the next year.");
      const result = await client.query(
        `update public.tasks set snoozed_until = $3
         where workspace_id = $1 and id = $2 and archived_at is null and completed_at is null returning id`,
        [workspaceId, taskId, at],
      );
      if (!result.rowCount)
        throw new ApiError(404, "NOT_FOUND", "Task not found.");
      await planReminder(client, workspaceId, taskId);
      return readTask(client, workspaceId, taskId);
    }),
  );

  // Tasks are never deleted; archiving takes one off every list.
  app.delete<Params>(`${path}/:taskId`, async (request, reply) => {
    await access(request, request.params.workspaceId, async (client) => {
      const result = await client.query(
        `update public.tasks set archived_at = statement_timestamp()
         where workspace_id = $1 and id = $2 and archived_at is null returning id`,
        [request.params.workspaceId, z.uuid().parse(request.params.taskId)],
      );
      if (!result.rowCount)
        throw new ApiError(404, "NOT_FOUND", "Task not found.");
    });
    return reply.code(204).send();
  });
}
