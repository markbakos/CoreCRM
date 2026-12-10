import { z } from "zod";

export const taskBuckets = [
  "overdue",
  "today",
  "upcoming",
  "later",
  "none",
  "done",
] as const;
export const taskSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  assigneeId: z.string().nullable(),
  assigneeName: z.string().nullable(),
  // A calendar date and an optional time on the wall clock of the workspace's time zone.
  dueOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  dueTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable(),
  completedAt: z.string().nullable(),
  companyId: z.uuid().nullable(),
  contactId: z.uuid().nullable(),
  dealId: z.uuid().nullable(),
  recordName: z.string().nullable(),
  recordType: z.enum(["company", "contact", "deal"]).nullable(),
  bucket: z.enum(taskBuckets),
  version: z.number().int().positive(),
});
export const memberSchema = z.object({
  userId: z.string(),
  name: z.string(),
});
export type Task = z.infer<typeof taskSchema>;
export type TaskBucket = Task["bucket"];
export type TaskMember = z.infer<typeof memberSchema>;
export type RecordRef = {
  type: "company" | "contact" | "deal";
  id: string;
};
export type TaskFields = {
  title: string;
  assigneeId: string | null;
  dueOn: string | null;
  dueTime: string | null;
};

const dateFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** "Fri 12 Dec" or "Fri 12 Dec, 09:00". The date has no zone, so it is never shifted. */
export function formatDue(dueOn: string | null, dueTime: string | null) {
  if (!dueOn) return "No date";
  const [year, month, day] = dueOn.split("-").map(Number);
  const text = dateFormat.format(new Date(Date.UTC(year!, month! - 1, day)));
  return dueTime ? `${text}, ${dueTime}` : text;
}

const bucketLabel: Partial<Record<TaskBucket, string>> = {
  overdue: "Overdue",
  today: "Today",
};
export function dueChip(task: Task) {
  if (task.bucket === "done")
    return { text: "Done", variant: "success" as const };
  return {
    text: bucketLabel[task.bucket]
      ? `${bucketLabel[task.bucket]}${task.dueTime ? `, ${task.dueTime}` : ""}`
      : formatDue(task.dueOn, task.dueTime),
    variant:
      task.bucket === "overdue"
        ? ("danger" as const)
        : task.bucket === "today"
          ? ("warning" as const)
          : ("neutral" as const),
  };
}

/** The date a quick choice such as "Tomorrow" means, as the same `YYYY-MM-DD` form the server stores. */
export function dateAfter(days: number, from = new Date()) {
  const date = new Date(
    from.getFullYear(),
    from.getMonth(),
    from.getDate() + days,
  );
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
