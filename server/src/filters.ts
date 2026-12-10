import { z } from "zod";
import type { Choice, Entity, FieldDef } from "./custom-values.js";
import { ApiError } from "./http-errors.js";
import { taskBucket } from "./tasks.js";

// A filter is a tree. Leaves compare one field; groups join their items with AND or OR.
export type Filter =
  | { op: "and" | "or"; items: Filter[] }
  | { field: string; op: string; value?: unknown };

const maxDepth = 4;
const maxNodes = 60;

const leafSchema = z.strictObject({
  field: z.string().min(1).max(60),
  op: z.string().min(1).max(30),
  value: z.unknown().optional(),
});
const groupOrLeaf: z.ZodType<Filter> = z.lazy(() =>
  z.union([
    z.strictObject({
      op: z.enum(["and", "or"]),
      items: z.array(groupOrLeaf).max(30),
    }),
    leafSchema,
  ]),
) as z.ZodType<Filter>;
// Measured without recursion first, so a huge nested body is a 400, not a stack overflow.
function isShallow(value: unknown) {
  const stack: [unknown, number][] = [[value, 0]];
  let seen = 0;
  while (stack.length) {
    const [node, depth] = stack.pop()!;
    if (++seen > maxNodes * 4 || depth > maxDepth + 2) return false;
    const items = (node as { items?: unknown } | null)?.items;
    if (Array.isArray(items))
      for (const item of items) stack.push([item, depth + 1]);
  }
  return true;
}
export const filterSchema: z.ZodType<Filter> = z
  .unknown()
  .refine(
    isShallow,
    "Groups are nested too deeply or there are too many conditions.",
  )
  .pipe(groupOrLeaf) as z.ZodType<Filter>;

export type FilterType =
  | "text"
  | "number"
  | "date"
  | "choice"
  | "multichoice"
  | "checkbox"
  | "user"
  | "ref"
  | "tags"
  | "taskstate";

export type FieldSpec = {
  key: string;
  label: string;
  type: FilterType;
  /** Where the value lives: a column expression, built with the bound parameters. */
  expr: (ctx: Ctx) => string;
  choices?: Choice[];
  custom?: boolean;
  /** Amounts are compared in the smallest currency unit (cents). */
  unit?: "minor";
  sortable: boolean;
};

export type Ctx = {
  alias: string;
  entity: Entity;
  params: unknown[];
  meId: string;
  timeZone: string;
  add: (value: unknown) => string;
};

export function newCtx(
  alias: string,
  entity: Entity,
  base: unknown[],
  meId: string,
  timeZone: string,
): Ctx {
  const params = base;
  return {
    alias,
    entity,
    params,
    meId,
    timeZone,
    add(value) {
      params.push(value);
      return `$${params.length}`;
    },
  };
}

export const operatorsByType: Record<FilterType, readonly string[]> = {
  text: [
    "contains",
    "not_contains",
    "is",
    "is_not",
    "starts_with",
    "is_empty",
    "is_not_empty",
  ],
  number: [
    "eq",
    "neq",
    "gt",
    "gte",
    "lt",
    "lte",
    "between",
    "is_empty",
    "is_not_empty",
  ],
  date: [
    "on",
    "before",
    "after",
    "between",
    "in_last_days",
    "in_next_days",
    "is_empty",
    "is_not_empty",
  ],
  choice: ["is", "is_not", "is_any_of", "is_empty", "is_not_empty"],
  multichoice: ["has_any", "has_all", "has_none", "is_empty", "is_not_empty"],
  checkbox: ["is"],
  user: ["is", "is_not", "is_any_of", "is_empty", "is_not_empty"],
  ref: ["is", "is_not", "is_empty", "is_not_empty"],
  tags: ["has_any", "has_all", "has_none", "is_empty", "is_not_empty"],
  taskstate: ["is_any_of"],
};

const bad = (message: string): never => {
  throw new ApiError(400, "VALIDATION", message);
};

export const escapeLike = (text: string) => text.replace(/[\\%_]/g, "\\$&");
const isUuid = (value: unknown): value is string =>
  typeof value === "string" && z.uuid().safeParse(value).success;

function text(value: unknown, label: string) {
  if (typeof value !== "string" || !value.trim() || value.length > 200)
    return bad(`${label}: enter some text to look for.`);
  return value.trim();
}
function numberValue(value: unknown, label: string) {
  if (typeof value !== "number" || !Number.isFinite(value))
    return bad(`${label}: enter a number.`);
  return value;
}
function list(value: unknown, label: string, max = 50) {
  if (!Array.isArray(value) || !value.length || value.length > max)
    return bad(`${label}: pick at least one.`);
  return value as unknown[];
}

// An ISO date, or { days: n } meaning today plus n days in the workspace time zone.
function dateValue(ctx: Ctx, value: unknown, label: string) {
  if (typeof value === "string") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value)))
      return bad(`${label}: enter a valid date.`);
    return `${ctx.add(value)}::date`;
  }
  const relative = z
    .strictObject({ days: z.number().int().min(-36500).max(36500) })
    .safeParse(value);
  if (!relative.success)
    return bad(`${label}: enter a date or a number of days from today.`);
  return `((statement_timestamp() at time zone ${ctx.add(ctx.timeZone)})::date + ${ctx.add(relative.data.days)}::int)`;
}

function compileLeaf(spec: FieldSpec, op: string, value: unknown, ctx: Ctx) {
  if (!operatorsByType[spec.type].includes(op))
    return bad(`${spec.label} cannot be filtered with "${op}".`);
  const e = spec.expr(ctx);
  const label = spec.label;
  switch (spec.type) {
    case "text": {
      if (op === "is_empty") return `coalesce(${e}, '') = ''`;
      if (op === "is_not_empty") return `coalesce(${e}, '') <> ''`;
      const v = text(value, label);
      if (op === "is") return `lower(${e}) = lower(${ctx.add(v)})`;
      if (op === "is_not")
        return `lower(coalesce(${e}, '')) <> lower(${ctx.add(v)})`;
      const pattern = (prefix: boolean) =>
        ctx.add(`${prefix ? "" : "%"}${escapeLike(v.toLowerCase())}%`);
      if (op === "starts_with")
        return `lower(${e}) like ${pattern(true)} escape '\\'`;
      if (op === "contains")
        return `lower(${e}) like ${pattern(false)} escape '\\'`;
      return `lower(coalesce(${e}, '')) not like ${pattern(false)} escape '\\'`;
    }
    case "number": {
      if (op === "is_empty") return `${e} is null`;
      if (op === "is_not_empty") return `${e} is not null`;
      if (op === "between") {
        const range = z.tuple([z.number(), z.number()]).safeParse(value);
        if (!range.success)
          return bad(`${label}: enter a lowest and a highest number.`);
        return `${e} between ${ctx.add(Math.min(...range.data))}::numeric and ${ctx.add(Math.max(...range.data))}::numeric`;
      }
      const sql = {
        eq: "=",
        neq: "<>",
        gt: ">",
        gte: ">=",
        lt: "<",
        lte: "<=",
      }[op]!;
      return `${e} ${sql} ${ctx.add(numberValue(value, label))}::numeric`;
    }
    case "date": {
      if (op === "is_empty") return `${e} is null`;
      if (op === "is_not_empty") return `${e} is not null`;
      if (op === "between") {
        const range = z.tuple([z.unknown(), z.unknown()]).safeParse(value);
        if (!range.success)
          return bad(`${label}: enter a first and a last date.`);
        return `${e} between ${dateValue(ctx, range.data[0], label)} and ${dateValue(ctx, range.data[1], label)}`;
      }
      if (op === "in_last_days" || op === "in_next_days") {
        const days = z.number().int().min(0).max(36500).safeParse(value);
        if (!days.success) return bad(`${label}: enter a number of days.`);
        const today = `(statement_timestamp() at time zone ${ctx.add(ctx.timeZone)})::date`;
        const n = ctx.add(days.data);
        return op === "in_last_days"
          ? `${e} between ${today} - ${n}::int and ${today}`
          : `${e} between ${today} and ${today} + ${n}::int`;
      }
      const sql = { on: "=", before: "<", after: ">" }[op]!;
      return `${e} ${sql} ${dateValue(ctx, value, label)}`;
    }
    case "checkbox":
      if (typeof value !== "boolean") return bad(`${label}: choose yes or no.`);
      return value ? `coalesce(${e}, false)` : `not coalesce(${e}, false)`;
    case "choice":
    case "user":
    case "ref": {
      if (op === "is_empty") return `${e} is null`;
      if (op === "is_not_empty") return `${e} is not null`;
      const resolve = (v: unknown) => {
        if (spec.type === "user" && v === "me") return ctx.meId;
        if (spec.type === "ref" && !isUuid(v))
          return bad(`${label}: pick a record.`);
        if (typeof v !== "string" || !v || v.length > 100)
          return bad(`${label}: pick a value.`);
        return v;
      };
      if (op === "is_any_of")
        return `${e} = any(${ctx.add(list(value, label).map(resolve))}::text[])`;
      if (op === "is") return `${e} = ${ctx.add(resolve(value))}`;
      return `${e} is distinct from ${ctx.add(resolve(value))}`;
    }
    case "multichoice": {
      if (op === "is_empty") return `coalesce(jsonb_array_length(${e}), 0) = 0`;
      if (op === "is_not_empty")
        return `coalesce(jsonb_array_length(${e}), 0) > 0`;
      const ids = ctx.add(list(value, label).map(String));
      if (op === "has_any") return `${e} ?| ${ids}::text[]`;
      if (op === "has_all") return `${e} ?& ${ids}::text[]`;
      return `not coalesce(${e} ?| ${ids}::text[], false)`;
    }
    case "tags": {
      const tagged = (cond: string) =>
        `exists (select 1 from public.record_tags rt where rt.workspace_id = ${ctx.alias}.workspace_id
           and rt.subject_type = '${ctx.entity}' and rt.subject_id = ${ctx.alias}.id ${cond})`;
      if (op === "is_empty") return `not ${tagged("")}`;
      if (op === "is_not_empty") return tagged("");
      const ids = list(value, label, 20);
      if (!ids.every(isUuid)) return bad(`${label}: pick tags from the list.`);
      const param = ctx.add(ids);
      if (op === "has_any")
        return tagged(`and rt.tag_id = any(${param}::uuid[])`);
      if (op === "has_none")
        return `not ${tagged(`and rt.tag_id = any(${param}::uuid[])`)}`;
      return `(select count(distinct rt.tag_id) from public.record_tags rt where rt.workspace_id = ${ctx.alias}.workspace_id
          and rt.subject_type = '${ctx.entity}' and rt.subject_id = ${ctx.alias}.id and rt.tag_id = any(${param}::uuid[])) = ${new Set(ids).size}`;
    }
    case "taskstate": {
      const wanted = list(value, label, 6).map(String);
      if (
        !wanted.every((w) =>
          ["none", "overdue", "today", "upcoming", "later"].includes(w),
        )
      )
        return bad(
          `${label}: pick from none, overdue, today, upcoming and later.`,
        );
      return `${e} = any(${ctx.add(wanted)}::text[])`;
    }
  }
}

export function compileFilter(
  filter: Filter | undefined,
  specs: Map<string, FieldSpec>,
  ctx: Ctx,
): string {
  if (!filter) return "true";
  let nodes = 0;
  const walk = (node: Filter, depth: number): string => {
    if (++nodes > maxNodes)
      return bad("This filter is too large. Remove some conditions.");
    if (depth > maxDepth) return bad("Groups are nested too deeply.");
    if ("items" in node) {
      if (!node.items.length) return "true";
      return `(${node.items.map((item) => walk(item, depth + 1)).join(node.op === "and" ? " and " : " or ")})`;
    }
    const spec = specs.get(node.field);
    if (!spec)
      return bad(`There is no field called "${node.field}" to filter on.`);
    return compileLeaf(spec, node.op, node.value, ctx);
  };
  return walk(filter, 0);
}

// ---- Fields of each record type ----

const col = (name: string) => (ctx: Ctx) => `${ctx.alias}.${name}`;
const builtIn = (
  key: string,
  label: string,
  type: FilterType,
  expr: (ctx: Ctx) => string,
  sortable = true,
): FieldSpec => ({ key, label, type, expr, sortable });

const common = [
  builtIn("tags", "Tags", "tags", () => "null", false),
  builtIn(
    "createdAt",
    "Created",
    "date",
    (c) => `(${c.alias}.created_at at time zone ${c.add(c.timeZone)})::date`,
  ),
  builtIn(
    "updatedAt",
    "Last changed",
    "date",
    (c) => `(${c.alias}.updated_at at time zone ${c.add(c.timeZone)})::date`,
  ),
];

const builtInFields: Record<Entity, FieldSpec[]> = {
  company: [
    builtIn("name", "Name", "text", (c) => `lower(${c.alias}.name)`),
    builtIn("domain", "Website domain", "text", col("domain")),
    builtIn("industry", "Industry", "text", col("industry")),
    builtIn("notes", "Notes", "text", col("notes"), false),
    ...common,
  ],
  contact: [
    builtIn("name", "Name", "text", (c) => `lower(${c.alias}.name)`),
    builtIn("email", "Email", "text", col("email")),
    builtIn("phone", "Phone", "text", col("phone")),
    builtIn("jobTitle", "Job title", "text", col("job_title")),
    builtIn(
      "companyId",
      "Company",
      "ref",
      (c) => `${c.alias}.company_id::text`,
      false,
    ),
    builtIn("notes", "Notes", "text", col("notes"), false),
    ...common,
  ],
  deal: [
    builtIn("title", "Name", "text", (c) => `lower(${c.alias}.title)`),
    builtIn("amount", "Value", "number", (c) => `${c.alias}.amount_minor`),
    builtIn("currency", "Currency", "choice", col("currency")),
    builtIn(
      "stageId",
      "Stage",
      "ref",
      (c) => `${c.alias}.stage_id::text`,
      false,
    ),
    builtIn(
      "pipelineId",
      "Pipeline",
      "ref",
      (c) => `${c.alias}.pipeline_id::text`,
      false,
    ),
    builtIn("ownerId", "Owner", "user", col("owner_id"), false),
    builtIn(
      "companyId",
      "Company",
      "ref",
      (c) => `${c.alias}.company_id::text`,
      false,
    ),
    builtIn(
      "contactId",
      "Contact",
      "ref",
      (c) => `${c.alias}.contact_id::text`,
      false,
    ),
    builtIn(
      "expectedCloseOn",
      "Expected close",
      "date",
      col("expected_close_on"),
    ),
    builtIn("closeReason", "Close reason", "text", col("close_reason")),
    {
      key: "nextTask",
      label: "Next task",
      type: "taskstate",
      sortable: false,
      expr: (c) => `coalesce((select ${taskBucket("t", "w")}
          from public.tasks t join public.workspaces w on w.id = t.workspace_id
          where t.workspace_id = ${c.alias}.workspace_id and t.deal_id = ${c.alias}.id
            and t.completed_at is null and t.archived_at is null
          order by t.due_on nulls last, t.due_time nulls last, t.created_at, t.id limit 1), 'none')`,
    },
    builtIn("notes", "Notes", "text", col("notes"), false),
    ...common,
  ],
};

const customTypeToFilter: Record<FieldDef["type"], FilterType> = {
  text: "text",
  longtext: "text",
  url: "text",
  email: "text",
  phone: "text",
  number: "number",
  money: "number",
  date: "date",
  checkbox: "checkbox",
  choice: "choice",
  multichoice: "multichoice",
  user: "user",
};

function customExpr(def: FieldDef) {
  const key = (ctx: Ctx) => ctx.add(def.key);
  switch (def.type) {
    case "number":
      return (ctx: Ctx) => `(${ctx.alias}.custom ->> ${key(ctx)})::numeric`;
    case "money":
      return (ctx: Ctx) =>
        `(${ctx.alias}.custom -> ${key(ctx)} ->> 'amountMinor')::numeric`;
    case "date":
      return (ctx: Ctx) => `(${ctx.alias}.custom ->> ${key(ctx)})::date`;
    case "checkbox":
      return (ctx: Ctx) => `(${ctx.alias}.custom ->> ${key(ctx)})::boolean`;
    case "multichoice":
      return (ctx: Ctx) => `(${ctx.alias}.custom -> ${key(ctx)})`;
    default:
      return (ctx: Ctx) => `(${ctx.alias}.custom ->> ${key(ctx)})`;
  }
}

/** The fields a list can filter and sort by: built-in ones plus the workspace's custom fields. */
export function fieldSpecs(
  entity: Entity,
  defs: FieldDef[],
): Map<string, FieldSpec> {
  const map = new Map<string, FieldSpec>();
  for (const spec of builtInFields[entity]) map.set(spec.key, spec);
  for (const def of defs) {
    if (def.archivedAt) continue;
    const type = customTypeToFilter[def.type];
    map.set(`custom.${def.key}`, {
      key: `custom.${def.key}`,
      label: def.label,
      type,
      expr: customExpr(def),
      choices: def.options.choices,
      custom: true,
      ...(def.type === "money" ? { unit: "minor" as const } : {}),
      sortable: type !== "multichoice",
    });
  }
  return map;
}
