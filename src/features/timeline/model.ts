import { z } from "zod";
import { formatMoney } from "../../shared/lib/money";

export const noteKinds = ["note", "call", "meeting"] as const;
export type NoteKind = (typeof noteKinds)[number];
export const noteLabel: Record<NoteKind, string> = {
  note: "Note",
  call: "Call",
  meeting: "Meeting",
};
export const noteSchema = z.object({
  id: z.uuid(),
  kind: z.enum(noteKinds),
  body: z.string(),
  pinned: z.boolean(),
  authorId: z.string(),
  authorName: z.string(),
  createdAt: z.string(),
  editedAt: z.string().nullable(),
});
export const activitySchema = z.object({
  seq: z.number(),
  id: z.uuid(),
  kind: z.string(),
  payload: z.record(z.string(), z.unknown()),
  occurredAt: z.string(),
  actorId: z.string().nullable(),
  actorName: z.string().nullable(),
  note: noteSchema
    .pick({
      id: true,
      kind: true,
      body: true,
      pinned: true,
      authorId: true,
      editedAt: true,
    })
    .nullable(),
});
export const timelineSchema = z.object({
  pinned: z.array(noteSchema),
  items: z.array(activitySchema),
  nextCursor: z.number().nullable(),
});
export type Note = z.infer<typeof noteSchema>;
export type Activity = z.infer<typeof activitySchema>;
export type TimelineFilter = "all" | "notes" | "tasks" | "changes";
export type RecordType = "company" | "contact" | "deal";

const text = (value: unknown) => (typeof value === "string" ? value : null);
const money = (amount: unknown, currency: unknown) =>
  typeof amount === "number" && typeof currency === "string"
    ? formatMoney(amount, currency)
    : "no value";

/** One plain sentence for a system event; notes are shown as notes, not through this. */
export function describeActivity(
  activity: Pick<Activity, "kind" | "payload">,
  recordType: RecordType,
) {
  const { kind, payload } = activity;
  switch (kind) {
    case "created":
      return `created this ${recordType}`;
    case "archived":
      return `archived this ${recordType}`;
    case "restored":
      return `restored this ${recordType}`;
    case "stage_changed":
      return `moved it from ${text(payload.from) ?? "a removed stage"} to ${text(payload.to) ?? "a removed stage"}`;
    case "owner_changed": {
      const [from, to] = [text(payload.from), text(payload.to)];
      return to
        ? from
          ? `changed the owner from ${from} to ${to}`
          : `assigned it to ${to}`
        : "removed the owner";
    }
    case "amount_changed":
      return `changed the value from ${money(payload.from, payload.fromCurrency)} to ${money(payload.to, payload.toCurrency)}`;
    case "task_created":
      return `added the task “${text(payload.title) ?? ""}”`;
    case "task_completed":
      return `completed the task “${text(payload.title) ?? ""}”`;
    case "task_reopened":
      return `reopened the task “${text(payload.title) ?? ""}”`;
    default:
      return "updated this record";
  }
}
