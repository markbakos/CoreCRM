import type { Task } from "./model";

const dayMs = 86_400_000;
/** Missed reminders older than this are not worth interrupting for. */
const staleAfterMs = dayMs;

/** When a task should remind, on the clock of this browser; null when it has no reminder. A date without a time is due at 09:00. */
export function reminderTime(task: Task): Date | null {
  if (task.snoozedUntil) return new Date(task.snoozedUntil);
  if (!task.dueOn || task.remindBeforeMinutes === null) return null;
  const [year, month, day] = task.dueOn.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const [hour, minute] = (task.dueTime ?? "09:00").split(":").map(Number) as [
    number,
    number,
  ];
  const due = new Date(year, month - 1, day, hour, minute);
  return new Date(due.getTime() - task.remindBeforeMinutes * 60_000);
}

/** The key that makes a reminder fire once: the task and the moment it asked for. */
export const reminderKey = (task: Task, at: Date) =>
  `${task.id}:${at.toISOString()}`;

/** Open tasks whose reminder has come up in the last day and was not shown yet. */
export function dueReminders(
  tasks: readonly Task[],
  now: Date,
  shown: ReadonlySet<string>,
) {
  return tasks.flatMap((task) => {
    if (task.completedAt) return [];
    const at = reminderTime(task);
    if (!at || at > now || now.getTime() - at.getTime() > staleAfterMs)
      return [];
    return shown.has(reminderKey(task, at)) ? [] : [{ task, at }];
  });
}
