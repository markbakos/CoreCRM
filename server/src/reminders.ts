import type { PoolClient, Pool } from "pg";
import { enqueueJob, type JobHandler } from "./jobs.js";
import { notify } from "./notifications.js";

type Db = Pick<Pool, "query"> | Pick<PoolClient, "query">;

// shortcut: set once at start-up. The browser-only edition has no worker, so it never plans reminders.
let enabled = false;
export const enableReminders = () => {
  enabled = true;
};

const offset = (timeZone: string, at: Date) => {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const n = (t: string) => Number(p.find((x) => x.type === t)!.value);
  return (
    Date.UTC(
      n("year"),
      n("month") - 1,
      n("day"),
      n("hour"),
      n("minute"),
      n("second"),
    ) - at.getTime()
  );
};

/** The moment a wall-clock date and time happen in a time zone. A time skipped by daylight saving lands just after the gap. */
export function zonedToUtc(date: string, time: string, timeZone: string) {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [h, min] = time.split(":").map(Number) as [number, number];
  const wall = Date.UTC(y, m - 1, d, h, min);
  let guess = wall - offset(timeZone, new Date(wall));
  guess = wall - offset(timeZone, new Date(guess));
  return new Date(guess);
}

export type ReminderTask = {
  due_on: string | null;
  due_time: string | null;
  remind_before_minutes: number | null;
  snoozed_until: Date | null;
  time_zone: string;
};

/** When a task should remind: the snooze if there is one, otherwise before it is due. A task with a date but no time is due at 09:00. */
export function reminderAt(task: ReminderTask) {
  if (task.snoozed_until) return task.snoozed_until;
  if (!task.due_on || task.remind_before_minutes === null) return null;
  const due = zonedToUtc(
    task.due_on,
    (task.due_time ?? "09:00").slice(0, 5),
    task.time_zone,
  );
  return new Date(due.getTime() - task.remind_before_minutes * 60_000);
}

const taskRow = `select t.id, t.title, t.workspace_id, coalesce(t.assignee_id, t.created_by) as person, t.due_on::text as due_on,
    to_char(t.due_time, 'HH24:MI') as due_time, t.remind_before_minutes, t.snoozed_until,
    coalesce(us.time_zone, w.time_zone) as time_zone, t.completed_at, t.archived_at
  from public.tasks t join public.workspaces w on w.id = t.workspace_id
  left join public.user_settings us on us.workspace_id = t.workspace_id and us.user_id = coalesce(t.assignee_id, t.created_by)
  where t.workspace_id = $1 and t.id = $2`;

type Row = ReminderTask & {
  id: string;
  title: string;
  workspace_id: string;
  person: string;
  completed_at: Date | null;
  archived_at: Date | null;
};

/**
 * Queues the reminder for a task, in the same transaction as the change that needs it. Call it after every
 * change to a task's date, time, reminder or snooze; the job checks the task again when it fires, so
 * an outdated one does nothing.
 */
export async function planReminder(
  db: Db,
  workspaceId: string,
  taskId: string,
  now = new Date(),
) {
  if (!enabled) return;
  const task = (await db.query<Row>(taskRow, [workspaceId, taskId])).rows[0];
  if (!task || task.completed_at || task.archived_at) return;
  const at = reminderAt(task);
  if (!at) return;
  // A task made after its reminder time does not remind about the past; a snooze always does.
  if (!task.snoozed_until && at.getTime() < now.getTime() - 60_000) return;
  await enqueueJob(db, {
    kind: "task.remind",
    workspaceId,
    runAt: at,
    payload: { taskId, at: at.toISOString() },
    dedupeKey: `remind:${taskId}:${at.toISOString()}`,
  });
}

/** The job that raises a reminder. It exits quietly when the task was completed, deleted, moved or snoozed since it was queued. */
export function taskReminderHandler(pool: Pool): JobHandler {
  return async (job) => {
    const { taskId, at } = job.payload as { taskId: string; at: string };
    if (!job.workspaceId) return;
    const task = (await pool.query<Row>(taskRow, [job.workspaceId, taskId]))
      .rows[0];
    if (!task || task.completed_at || task.archived_at) return;
    if (reminderAt(task)?.toISOString() !== at) return;
    await notify(pool, {
      workspaceId: job.workspaceId,
      userId: task.person,
      kind: "task_due",
      title: `Task due: ${task.title}`,
      body: task.due_on
        ? `Due ${task.due_on}${task.due_time ? ` at ${task.due_time}` : ""}`
        : "You snoozed this task.",
      subject: { type: "task", id: taskId },
      dedupeKey: `remind:${taskId}:${at}`,
    });
  };
}
