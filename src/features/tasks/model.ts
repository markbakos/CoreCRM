import { z } from "zod";

export const taskBuckets = [
  "overdue",
  "today",
  "upcoming",
  "later",
  "none",
  "done",
] as const;
export const reminderOffsets = [0, 15, 60, 1440] as const;
export type ReminderOffset = (typeof reminderOffsets)[number];
export const reminderLabel: Record<ReminderOffset, string> = {
  0: "At the due time",
  15: "15 minutes before",
  60: "1 hour before",
  1440: "1 day before",
};

export const recurrenceSchema = z.object({
  unit: z.enum(["day", "week", "month"]),
  every: z.number().int().min(1).max(365),
  weekdays: z.array(z.number().int().min(0).max(6)).optional(),
  monthly: z.enum(["date", "nth_weekday"]).optional(),
  ends: z.discriminatedUnion("type", [
    z.object({ type: z.literal("never") }),
    z.object({ type: z.literal("count"), count: z.number().int().min(1) }),
    z.object({ type: z.literal("date"), on: z.string() }),
  ]),
});
export type Recurrence = z.infer<typeof recurrenceSchema>;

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
  remindBeforeMinutes: z
    .union([z.literal(0), z.literal(15), z.literal(60), z.literal(1440)])
    .nullable(),
  snoozedUntil: z.string().nullable(),
  recurrence: recurrenceSchema.nullable(),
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
  remindBeforeMinutes: ReminderOffset | null;
  recurrence: Recurrence | null;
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

/** A short sentence for a repeat rule, such as "Every 2 weeks on Mon, Wed". */
export function describeRecurrence(rule: Recurrence) {
  const unit = { day: "day", week: "week", month: "month" }[rule.unit];
  const every = rule.every === 1 ? unit : `${rule.every} ${unit}s`;
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const days =
    rule.unit === "week" && rule.weekdays?.length
      ? ` on ${[...rule.weekdays]
          .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
          .map((day) => names[day])
          .join(", ")}`
      : "";
  const nth =
    rule.unit === "month" && rule.monthly === "nth_weekday"
      ? " on the same weekday"
      : "";
  const ends =
    rule.ends.type === "count"
      ? `, ${rule.ends.count} times`
      : rule.ends.type === "date"
        ? `, until ${rule.ends.on}`
        : "";
  return `Every ${every}${days}${nth}${ends}`;
}
