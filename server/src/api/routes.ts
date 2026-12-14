import { z } from "zod";
import { declareRoutes, type Scope } from "./registry.js";
import * as s from "./schemas.js";

const W = "/api/workspaces/:workspaceId";
const id = z.uuid();
const archivedAt = z.iso.datetime({ offset: true }).nullable();
const custom = z.record(z.string(), z.unknown());
const version = z
  .number()
  .int()
  .positive()
  .optional()
  .describe("Fails with 409 if the record changed since this version");
const cursorQuery = {
  limit: z.coerce.number().int().min(1).max(100).default(50),
  after: z.string().optional().describe("The nextCursor of the previous page"),
};
const recordParams = {
  type: "company, contact or deal",
  recordId: "The record's id",
};

// A record's stored fields as an update body, for updates that send only what changes.
const pick = (record: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, record[key]]));

const companyInput = {
  name: z.string().min(1).max(100),
  domain: z.string().max(253).optional().describe("Such as example.com"),
  industry: z.string().max(100).optional(),
  notes: z.string().max(5000).optional(),
  custom: custom.optional(),
};
const contactInput = {
  name: z.string().min(1).max(100),
  email: z.string().max(254).optional(),
  phone: z.string().max(50).optional(),
  jobTitle: z.string().max(100).optional(),
  notes: z.string().max(5000).optional(),
  companyId: id.nullable().optional(),
  custom: custom.optional(),
  methods: z
    .array(
      z.object({
        kind: z.enum(["email", "phone"]),
        label: z.enum(["work", "home", "mobile", "other"]),
        value: z.string(),
      }),
    )
    .max(10)
    .optional()
    .describe("Extra emails and phones"),
};
const recordList = {
  q: z.string().max(100).optional().describe("Search text"),
  sort: z.enum(["asc", "desc"]).default("asc"),
  archived: z.enum(["exclude", "include", "only"]).default("exclude"),
  ...cursorQuery,
};

declareRoutes(
  // Companies
  {
    id: "companies.list",
    method: "GET",
    path: `${W}/companies`,
    scope: "companies:read",
    kind: "read",
    summary: "List companies, by name, with search and paging",
    query: z.object(recordList),
    response: s.pageOf(s.company),
  },
  {
    id: "companies.get",
    method: "GET",
    path: `${W}/companies/:recordId`,
    scope: "companies:read",
    kind: "read",
    summary: "Get one company",
    params: { recordId: "The company's id" },
    response: s.company,
  },
  {
    id: "companies.create",
    method: "POST",
    path: `${W}/companies`,
    scope: "companies:write",
    kind: "write",
    summary: "Create a company",
    body: z.object({ ...companyInput, requestId: id.optional() }),
    response: s.company,
    status: 201,
    example: { name: "Acme Ltd", domain: "acme.example", industry: "Retail" },
  },
  {
    id: "companies.update",
    method: "PATCH",
    path: `${W}/companies/:recordId`,
    scope: "companies:write",
    kind: "write",
    summary:
      "Change a company; send only the fields that change. Set archivedAt to archive, null to restore",
    params: { recordId: "The company's id" },
    body: z.object({
      ...Object.fromEntries(
        Object.entries(companyInput).map(([k, v]) => [k, v.optional()]),
      ),
      archivedAt: archivedAt.optional(),
      expectedVersion: version,
    }),
    response: s.company,
    example: { industry: "Wholesale" },
    merge: {
      read: "companies.get",
      fromRecord: (r) =>
        pick(r, ["name", "domain", "industry", "notes", "archivedAt"]),
    },
  },
  // Contacts
  {
    id: "contacts.list",
    method: "GET",
    path: `${W}/contacts`,
    scope: "contacts:read",
    kind: "read",
    summary: "List contacts, by name, with search and paging",
    query: z.object(recordList),
    response: s.pageOf(s.contact),
  },
  {
    id: "contacts.get",
    method: "GET",
    path: `${W}/contacts/:recordId`,
    scope: "contacts:read",
    kind: "read",
    summary: "Get one contact",
    params: { recordId: "The contact's id" },
    response: s.contact,
  },
  {
    id: "contacts.create",
    method: "POST",
    path: `${W}/contacts`,
    scope: "contacts:write",
    kind: "write",
    summary: "Create a contact",
    body: z.object({ ...contactInput, requestId: id.optional() }),
    response: s.contact,
    status: 201,
    example: { name: "Ann Lee", email: "ann@acme.example", jobTitle: "Buyer" },
  },
  {
    id: "contacts.update",
    method: "PATCH",
    path: `${W}/contacts/:recordId`,
    scope: "contacts:write",
    kind: "write",
    summary:
      "Change a contact; send only the fields that change. Set archivedAt to archive, null to restore",
    params: { recordId: "The contact's id" },
    body: z.object({
      ...Object.fromEntries(
        Object.entries(contactInput).map(([k, v]) => [k, v.optional()]),
      ),
      archivedAt: archivedAt.optional(),
      expectedVersion: version,
    }),
    response: s.contact,
    example: { phone: "+36 30 123 4567" },
    merge: {
      read: "contacts.get",
      fromRecord: (r) =>
        pick(r, [
          "name",
          "email",
          "phone",
          "jobTitle",
          "notes",
          "companyId",
          "archivedAt",
        ]),
    },
  },
  // Deals
  {
    id: "deals.list",
    method: "GET",
    path: `${W}/deals`,
    scope: "deals:read",
    kind: "read",
    summary: "List the deals of one pipeline, in board order (up to 1000)",
    query: z.object({
      pipelineId: id,
      q: z.string().max(100).optional(),
      ownerId: z.string().optional(),
      archived: z.enum(["exclude", "include"]).default("exclude"),
    }),
    response: s.truncatedListOf(s.deal),
  },
  {
    id: "deals.get",
    method: "GET",
    path: `${W}/deals/:dealId`,
    scope: "deals:read",
    kind: "read",
    summary: "Get one deal",
    params: { dealId: "The deal's id" },
    response: s.deal,
  },
  {
    id: "deals.create",
    method: "POST",
    path: `${W}/deals`,
    scope: "deals:write",
    kind: "write",
    summary: "Create a deal in a stage",
    body: z.object({
      title: z.string().min(1).max(120),
      stageId: id,
      companyId: id.nullable().optional(),
      contactId: id.nullable().optional(),
      ownerId: z.string().nullable().optional(),
      amountMinor: z
        .number()
        .int()
        .min(0)
        .nullable()
        .optional()
        .describe("Minor units, such as cents"),
      currency: z
        .string()
        .length(3)
        .optional()
        .describe("Defaults to the workspace currency"),
      expectedCloseOn: z.iso.date().nullable().optional(),
      closeReason: z.string().max(200).nullable().optional(),
      notes: z.string().max(5000).optional(),
      custom: custom.optional(),
      requestId: id.optional(),
    }),
    response: s.deal,
    status: 201,
    example: {
      title: "Acme renewal",
      stageId: "00000000-0000-4000-8000-000000000000",
    },
  },
  {
    id: "deals.update",
    method: "PATCH",
    path: `${W}/deals/:dealId`,
    scope: "deals:write",
    kind: "write",
    summary:
      "Change a deal; send only the fields that change. Use deals.move to change its stage",
    params: { dealId: "The deal's id" },
    body: z.object({
      title: z.string().min(1).max(120).optional(),
      companyId: id.nullable().optional(),
      contactId: id.nullable().optional(),
      ownerId: z.string().nullable().optional(),
      amountMinor: z.number().int().min(0).nullable().optional(),
      currency: z.string().length(3).optional(),
      expectedCloseOn: z.iso.date().nullable().optional(),
      closeReason: z.string().max(200).nullable().optional(),
      notes: z.string().max(5000).optional(),
      archivedAt: archivedAt.optional(),
      custom: custom.optional(),
      expectedVersion: version,
    }),
    response: s.deal,
    example: { amountMinor: 250000 },
    merge: {
      read: "deals.get",
      fromRecord: (r) =>
        pick(r, [
          "title",
          "companyId",
          "contactId",
          "ownerId",
          "amountMinor",
          "currency",
          "expectedCloseOn",
          "closeReason",
          "notes",
          "archivedAt",
        ]),
    },
  },
  {
    id: "deals.move",
    method: "POST",
    path: `${W}/deals/:dealId/move`,
    scope: "deals:write",
    kind: "write",
    summary: "Move a deal to a stage, before another deal or at the end",
    params: { dealId: "The deal's id" },
    body: z.object({
      stageId: id,
      beforeId: id
        .nullable()
        .default(null)
        .describe("The deal to sit before; null puts it last"),
    }),
    response: s.deal,
    example: {
      stageId: "00000000-0000-4000-8000-000000000000",
      beforeId: null,
    },
  },
  // Tasks
  {
    id: "tasks.list",
    method: "GET",
    path: `${W}/tasks`,
    scope: "tasks:read",
    kind: "read",
    summary: "List tasks (up to 1000), by assignee, status or record",
    query: z.object({
      assignee: z.string().optional().describe("A user id, me or none"),
      status: z.enum(["open", "done", "all"]).default("open"),
      companyId: id.optional(),
      contactId: id.optional(),
      dealId: id.optional(),
    }),
    response: s.truncatedListOf(s.task),
  },
  {
    id: "tasks.create",
    method: "POST",
    path: `${W}/tasks`,
    scope: "tasks:write",
    kind: "write",
    summary:
      "Create a task, optionally on one record, with a reminder or a repeat",
    body: z.object({
      title: z.string().min(1).max(200),
      assigneeId: z.string().nullable().optional(),
      dueOn: z.iso.date().nullable().optional(),
      dueTime: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .nullable()
        .optional(),
      remindBeforeMinutes: z
        .union([z.literal(0), z.literal(15), z.literal(60), z.literal(1440)])
        .nullable()
        .optional(),
      recurrence: s.recurrence.nullable().optional(),
      companyId: id.nullable().optional(),
      contactId: id.nullable().optional(),
      dealId: id.nullable().optional(),
      requestId: id.optional(),
    }),
    response: s.task,
    status: 201,
    example: { title: "Send the quote", dueOn: "2027-01-15" },
  },
  {
    id: "tasks.update",
    method: "PATCH",
    path: `${W}/tasks/:taskId`,
    scope: "tasks:write",
    kind: "write",
    summary: "Change a task; send only the fields that change",
    params: { taskId: "The task's id" },
    body: z.object({
      title: z.string().min(1).max(200).optional(),
      assigneeId: z.string().nullable().optional(),
      dueOn: z.iso.date().nullable().optional(),
      dueTime: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .nullable()
        .optional(),
      remindBeforeMinutes: z
        .union([z.literal(0), z.literal(15), z.literal(60), z.literal(1440)])
        .nullable()
        .optional(),
      recurrence: s.recurrence.nullable().optional(),
      expectedVersion: version,
    }),
    response: s.task,
    example: { dueOn: "2027-01-20" },
    merge: {
      read: "tasks.get",
      fromRecord: (r) =>
        pick(r, [
          "title",
          "assigneeId",
          "dueOn",
          "dueTime",
          "remindBeforeMinutes",
          "recurrence",
        ]),
    },
  },
  {
    id: "tasks.get",
    method: "GET",
    path: `${W}/tasks/:taskId`,
    scope: "tasks:read",
    kind: "read",
    summary: "Get one task",
    params: { taskId: "The task's id" },
    response: s.task,
  },
  {
    id: "tasks.complete",
    method: "POST",
    path: `${W}/tasks/:taskId/complete`,
    scope: "tasks:write",
    kind: "write",
    summary: "Mark a task done; a repeating task makes its next one",
    params: { taskId: "The task's id" },
    response: s.task,
  },
  {
    id: "tasks.reopen",
    method: "POST",
    path: `${W}/tasks/:taskId/reopen`,
    scope: "tasks:write",
    kind: "write",
    summary: "Reopen a finished task",
    params: { taskId: "The task's id" },
    response: s.task,
  },
  {
    id: "tasks.reschedule",
    method: "POST",
    path: `${W}/tasks/:taskId/reschedule`,
    scope: "tasks:write",
    kind: "write",
    summary: "Move a task to another date and time, keeping everything else",
    params: { taskId: "The task's id" },
    body: z.object({
      dueOn: z.iso.date(),
      dueTime: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .nullable(),
      expectedVersion: z.number().int().positive(),
    }),
    response: s.task,
    example: { dueOn: "2027-01-22", dueTime: null, expectedVersion: 1 },
  },
  {
    id: "tasks.snooze",
    method: "POST",
    path: `${W}/tasks/:taskId/snooze`,
    scope: "tasks:write",
    kind: "write",
    summary: "Hold a task's reminder back until a later time (within a year)",
    params: { taskId: "The task's id" },
    body: z.object({ until: z.iso.datetime() }),
    response: s.task,
  },
  {
    id: "tasks.archive",
    method: "DELETE",
    path: `${W}/tasks/:taskId`,
    scope: "tasks:write",
    kind: "destructive",
    summary: "Remove a task from every list",
    params: { taskId: "The task's id" },
    response: z.undefined(),
    status: 204,
  },
  // Timeline and notes
  {
    id: "activities.timeline",
    method: "GET",
    path: `${W}/records/:type/:recordId/timeline`,
    scope: "activities:read",
    kind: "read",
    summary:
      "A record's timeline: notes, calls, meetings and changes, newest first",
    params: recordParams,
    query: z.object({
      filter: z.enum(["all", "notes", "tasks", "changes"]).default("all"),
      after: z.coerce
        .number()
        .int()
        .positive()
        .optional()
        .describe("The nextCursor of the previous page"),
      limit: z.coerce.number().int().min(1).max(100).default(30),
    }),
    response: z.object({
      pinned: z.array(s.note),
      items: z.array(s.activity),
      nextCursor: z.number().int().nullable(),
    }),
  },
  {
    id: "notes.create",
    method: "POST",
    path: `${W}/records/:type/:recordId/notes`,
    scope: "notes:write",
    kind: "write",
    summary:
      "Add a note, call or meeting to a record; mentioned people are notified",
    params: recordParams,
    body: z.object({
      kind: z.enum(["note", "call", "meeting"]),
      body: z.string().min(1).max(5000),
      mentions: z
        .array(z.string())
        .max(20)
        .optional()
        .describe("User ids of workspace members"),
    }),
    response: s.note,
    status: 201,
    example: { kind: "call", body: "Spoke to the buyer; sending a quote." },
  },
  {
    id: "notes.update",
    method: "PATCH",
    path: `${W}/notes/:noteId`,
    scope: "notes:write",
    kind: "write",
    summary: "Edit or pin a note",
    params: { noteId: "The note's id" },
    body: z.object({
      body: z.string().min(1).max(5000).optional(),
      pinned: z.boolean().optional(),
      mentions: z.array(z.string()).max(20).optional(),
    }),
    response: s.note,
    example: { pinned: true },
  },
  // Tags
  {
    id: "tags.list",
    method: "GET",
    path: `${W}/tags`,
    scope: "tags:read",
    kind: "read",
    summary: "List the workspace's tags with how often each is used",
    response: s.listOf(s.tagWithUses),
  },
  {
    id: "tags.create",
    method: "POST",
    path: `${W}/tags`,
    scope: "tags:write",
    kind: "write",
    summary: "Create a tag",
    body: z.object({
      name: z.string().min(1).max(40),
      color: z.enum(s.tagColors).default("gray"),
    }),
    response: s.tag.extend({ uses: z.number().int().optional() }),
    status: 201,
    example: { name: "VIP", color: "purple" },
  },
  {
    id: "tags.set",
    method: "PUT",
    path: `${W}/records/:type/:recordId/tags`,
    scope: "tags:write",
    kind: "write",
    summary: "Set exactly which tags a record has",
    params: recordParams,
    body: z.object({ tagIds: z.array(id).max(20) }),
    response: s.listOf(s.tag),
  },
  // Reference data
  {
    id: "pipelines.list",
    method: "GET",
    path: `${W}/pipelines`,
    scope: "pipelines:read",
    kind: "read",
    summary: "List pipelines with their stages in order",
    query: z.object({
      archived: z.enum(["exclude", "include"]).default("exclude"),
    }),
    response: s.listOf(s.pipeline),
  },
  {
    id: "fields.list",
    method: "GET",
    path: `${W}/custom-fields`,
    scope: "fields:read",
    kind: "read",
    summary: "List custom field definitions",
    query: z.object({
      entity: z.enum(["company", "contact", "deal"]).optional(),
      archived: z.enum(["exclude", "include"]).default("exclude"),
    }),
    response: s.listOf(s.field),
  },
  {
    id: "views.list",
    method: "GET",
    path: `${W}/views`,
    scope: "views:read",
    kind: "read",
    summary: "List saved views (shared ones and the key owner's own)",
    query: z.object({
      entity: z.enum(["company", "contact", "deal", "task"]).optional(),
    }),
    response: s.listOf(s.view),
  },
);

const entityScope = (params: Record<string, string>): Scope | undefined =>
  ({ company: "companies:read", contact: "contacts:read", deal: "deals:read" })[
    params.entity ?? ""
  ] as Scope | undefined;
const filterNode: z.ZodType = z.lazy(() =>
  z.union([
    z.object({
      op: z.enum(["and", "or"]),
      conditions: z.array(filterNode).min(1),
    }),
    z.object({
      field: z.string(),
      op: z.string(),
      value: z.unknown().optional(),
    }),
  ]),
);

declareRoutes(
  {
    id: "workspace.whoami",
    tool: "whoami",
    method: "GET",
    path: `${W}/whoami`,
    scope: "workspace:read",
    anyKey: true,
    kind: "read",
    summary:
      "The workspace, the person this acts as, and the key used with its scopes",
    response: s.whoami,
  },
  {
    id: "workspace.home",
    tool: "my_day",
    method: "GET",
    path: `${W}/home`,
    scope: "tasks:read",
    alsoRequires: ["deals:read", "activities:read"],
    kind: "read",
    summary:
      "My day: counts of overdue, due today and upcoming tasks, open deals with no next task, and what teammates changed",
    response: s.home,
  },
  {
    id: "workspace.calendar",
    tool: "calendar",
    method: "GET",
    path: `${W}/calendar`,
    scope: "tasks:read",
    alsoRequires: ["deals:read"],
    kind: "read",
    summary: "Tasks and deal close dates between two dates (up to 62 days)",
    query: z.object({
      from: z.iso.date(),
      to: z.iso.date(),
      who: z.enum(["me", "all"]).default("me"),
    }),
    response: s.calendar,
  },
  {
    id: "workspace.search",
    tool: "search",
    method: "GET",
    path: `${W}/search`,
    scope: "companies:read",
    alsoRequires: ["contacts:read", "deals:read", "tasks:read", "notes:read"],
    kind: "read",
    summary:
      "Find companies, contacts, deals, tasks and notes by part of a name, email or text",
    query: z.object({ q: z.string().min(1).max(100) }),
    response: s.listOf(s.searchHit),
  },
  {
    id: "records.fields",
    tool: "list_filter_fields",
    method: "GET",
    path: `${W}/query/:entity/fields`,
    scope: "companies:read",
    scopeFor: entityScope,
    kind: "read",
    summary:
      "The fields of companies, contacts or deals that can be filtered, sorted and shown, with their operators",
    params: { entity: "company, contact or deal" },
    response: s.listOf(s.queryField),
  },
  {
    id: "records.query",
    tool: "query_records",
    method: "POST",
    path: `${W}/query/:entity`,
    scope: "companies:read",
    scopeFor: entityScope,
    kind: "read",
    safe: true,
    summary:
      "Find records with any combination of filters, sorting and search (reads only, up to 100 a page)",
    params: { entity: "company, contact or deal" },
    body: z.object({
      filter: filterNode
        .optional()
        .describe(
          "A tree of and/or groups and {field, op, value} conditions; see records.fields",
        ),
      sort: z
        .array(z.object({ field: z.string(), dir: z.enum(["asc", "desc"]) }))
        .max(3)
        .optional(),
      q: z.string().max(100).optional(),
      archived: z.enum(["exclude", "include", "only"]).default("exclude"),
      after: z
        .string()
        .optional()
        .describe("The nextCursor of the previous page"),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    }),
    response: s.pageOf(z.union([s.company, s.contact, s.deal])),
    example: {
      filter: { field: "name", op: "contains", value: "acme" },
      limit: 20,
    },
  },
);
