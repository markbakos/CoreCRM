import { z } from "zod";

// What the public API sends. Fields not listed here are never sent, so adding an internal column cannot leak it.

const id = z.uuid();
const timestamp = z.string().describe("ISO 8601 date and time");
const date = z.string().describe("A calendar date, YYYY-MM-DD");
export const tagColors = [
  "gray",
  "red",
  "orange",
  "yellow",
  "green",
  "teal",
  "blue",
  "purple",
] as const;

export const tag = z.object({
  id,
  name: z.string(),
  color: z.enum(tagColors),
});
export const tagWithUses = tag.extend({ uses: z.number().int() });
const custom = z
  .record(z.string(), z.unknown())
  .describe("Custom field values by field key");
const method = z.object({
  kind: z.enum(["email", "phone"]),
  label: z.enum(["work", "home", "mobile", "other"]),
  value: z.string(),
});

export const company = z.object({
  id,
  name: z.string(),
  domain: z.string(),
  industry: z.string(),
  notes: z.string(),
  archivedAt: timestamp.nullable(),
  version: z.number().int(),
  custom,
  tags: z.array(tag),
  contactCount: z.number().int(),
});
export const contact = z.object({
  id,
  name: z.string(),
  email: z.string(),
  phone: z.string(),
  jobTitle: z.string(),
  notes: z.string(),
  companyId: id.nullable(),
  companyName: z.string().nullable(),
  archivedAt: timestamp.nullable(),
  version: z.number().int(),
  custom,
  methods: z.array(method),
  tags: z.array(tag),
});
const bucket = z.enum([
  "overdue",
  "today",
  "upcoming",
  "later",
  "none",
  "done",
]);
export const deal = z.object({
  id,
  title: z.string(),
  companyId: id.nullable(),
  companyName: z.string().nullable(),
  contactId: id.nullable(),
  contactName: z.string().nullable(),
  ownerId: z.string().nullable(),
  ownerName: z.string().nullable(),
  pipelineId: id,
  stageId: id,
  position: z.number(),
  amountMinor: z
    .number()
    .nullable()
    .describe("Amount in minor units, such as cents"),
  currency: z.string(),
  expectedCloseOn: date.nullable(),
  closeReason: z.string().nullable(),
  notes: z.string(),
  archivedAt: timestamp.nullable(),
  version: z.number().int(),
  custom,
  tags: z.array(tag),
  nextTask: z
    .object({
      id,
      title: z.string(),
      dueOn: date.nullable(),
      dueTime: z.string().nullable(),
      bucket,
    })
    .nullable(),
});
export const recurrence = z.object({
  unit: z.enum(["day", "week", "month"]),
  every: z.number().int(),
  weekdays: z.array(z.number().int()).optional(),
  monthly: z.enum(["date", "nth_weekday"]).optional(),
  ends: z.discriminatedUnion("type", [
    z.object({ type: z.literal("never") }),
    z.object({ type: z.literal("count"), count: z.number().int() }),
    z.object({ type: z.literal("date"), on: date }),
  ]),
});
export const task = z.object({
  id,
  title: z.string(),
  assigneeId: z.string().nullable(),
  assigneeName: z.string().nullable(),
  dueOn: date.nullable(),
  dueTime: z.string().nullable().describe("HH:MM on the workspace's clock"),
  completedAt: timestamp.nullable(),
  companyId: id.nullable(),
  contactId: id.nullable(),
  dealId: id.nullable(),
  remindBeforeMinutes: z.number().int().nullable(),
  snoozedUntil: timestamp.nullable(),
  recurrence: recurrence.nullable(),
  recordName: z.string().nullable(),
  recordType: z.enum(["company", "contact", "deal"]).nullable(),
  bucket,
  version: z.number().int(),
});
export const note = z.object({
  id,
  kind: z.enum(["note", "call", "meeting"]),
  body: z.string(),
  pinned: z.boolean(),
  mentions: z.array(z.string()),
  authorId: z.string(),
  authorName: z.string(),
  createdAt: timestamp,
  editedAt: timestamp.nullable(),
});
export const activity = z.object({
  seq: z.number().int(),
  id,
  kind: z.string(),
  payload: z.record(z.string(), z.unknown()),
  occurredAt: timestamp,
  actorId: z.string().nullable(),
  actorName: z.string().nullable(),
  note: note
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
export const stage = z.object({
  id,
  name: z.string(),
  kind: z.enum(["open", "won", "lost"]),
  position: z.number().int(),
});
export const pipeline = z.object({
  id,
  name: z.string(),
  position: z.number().int(),
  archivedAt: timestamp.nullable(),
  stalledAfterDays: z.number().int().nullable(),
  version: z.number().int(),
  stages: z.array(stage),
});
export const field = z.object({
  id,
  entity: z.enum(["company", "contact", "deal"]),
  key: z.string(),
  label: z.string(),
  type: z.string(),
  options: z.record(z.string(), z.unknown()),
  required: z.boolean(),
  defaultValue: z.unknown(),
  help: z.string().nullable(),
  position: z.number().int(),
  pinned: z.boolean(),
  archivedAt: timestamp.nullable(),
});
export const view = z.object({
  id,
  entity: z.enum(["company", "contact", "deal", "task"]),
  name: z.string(),
  shared: z.boolean(),
  isDefault: z.boolean(),
  config: z.record(z.string(), z.unknown()),
  version: z.number().int(),
  canEdit: z.boolean(),
});

const page = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    total: z.number().int(),
    nextCursor: z.string().nullable(),
  });
export const pageOf = page;
export const listOf = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item) });
export const truncatedListOf = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), truncated: z.boolean() });

export const whoami = z.object({
  workspace: z.object({
    id,
    name: z.string(),
    currency: z.string(),
    timeZone: z.string(),
  }),
  person: z.object({
    id: z.string(),
    name: z.string(),
    role: z.enum(["owner", "admin", "member"]),
  }),
  key: z
    .object({
      id,
      name: z.string(),
      prefix: z.string(),
      scopes: z.array(z.string()),
      expiresAt: timestamp.nullable(),
    })
    .nullable()
    .describe("The API key used for this request; null when signed in"),
});
export const home = z.object({
  counts: z.object({
    overdue: z.number().int(),
    today: z.number().int(),
    upcoming: z.number().int(),
  }),
  dealsWithoutTask: z.array(
    z.object({
      id,
      title: z.string(),
      companyName: z.string().nullable(),
      amountMinor: z.number().nullable(),
      currency: z.string(),
      stageName: z.string(),
    }),
  ),
  recent: z.array(
    z.object({
      seq: z.number(),
      kind: z.string(),
      payload: z.record(z.string(), z.unknown()),
      occurredAt: timestamp,
      actorName: z.string().nullable(),
      subjectType: z.enum(["company", "contact", "deal"]),
      subjectId: id,
      subjectName: z.string().nullable(),
    }),
  ),
});
const minor = z.union([z.number(), z.string()]).nullable();
export const calendar = z.object({
  tasks: z.array(
    z.object({
      id,
      title: z.string(),
      dueOn: date,
      dueTime: z.string().nullable(),
      completedAt: timestamp.nullable(),
      assigneeId: z.string().nullable(),
      assigneeName: z.string().nullable(),
      companyId: id.nullable(),
      contactId: id.nullable(),
      dealId: id.nullable(),
      version: z.number().int(),
    }),
  ),
  deals: z.array(
    z.object({
      id,
      title: z.string(),
      expectedCloseOn: date,
      ownerId: z.string().nullable(),
      amountMinor: minor,
      currency: z.string(),
    }),
  ),
});
export const searchHit = z.object({
  type: z.enum(["company", "contact", "deal", "task", "note"]),
  id,
  title: z.string(),
  subtitle: z.string(),
  recordType: z.enum(["company", "contact", "deal"]).nullable(),
  recordId: id.nullable(),
});
export const queryField = z.object({
  key: z.string(),
  label: z.string(),
  type: z.string(),
  operators: z.array(z.string()),
  choices: z.array(z.record(z.string(), z.unknown())).nullable(),
  custom: z.boolean(),
  unit: z.string().nullable(),
  sortable: z.boolean(),
});
