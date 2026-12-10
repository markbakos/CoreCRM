import type { PoolClient } from "pg";
import { z } from "zod";
import { currencyCode } from "./currency.js";
import { ApiError } from "./http-errors.js";

// The records that carry custom fields are the same three kinds a timeline belongs to.
export {
  subjectTypes as entities,
  subjectTable as entityTable,
  type SubjectType as Entity,
} from "./activities.js";
import type { SubjectType as Entity } from "./activities.js";

export const fieldTypes = [
  "text",
  "longtext",
  "number",
  "money",
  "date",
  "checkbox",
  "choice",
  "multichoice",
  "url",
  "email",
  "phone",
  "user",
] as const;
export type FieldType = (typeof fieldTypes)[number];

export type Choice = {
  id: string;
  label: string;
  color?: string;
  archived?: boolean;
};
export type FieldDef = {
  id: string;
  entity: Entity;
  key: string;
  label: string;
  type: FieldType;
  options: { choices?: Choice[]; currency?: string; decimals?: number };
  required: boolean;
  defaultValue: unknown;
  help: string | null;
  position: number;
  pinned: boolean;
  archivedAt: string | null;
  version: number;
};

export type CustomValues = Record<string, unknown>;

const fieldSelect = `id, entity, key, label, type, options, required, default_value as "defaultValue",
  help, position, pinned, archived_at as "archivedAt", version`;

export async function loadFieldDefs(
  client: PoolClient,
  workspaceId: string,
  entity: Entity,
) {
  const result = await client.query<FieldDef>(
    `select ${fieldSelect} from public.custom_fields
     where workspace_id = $1 and entity = $2 order by position, created_at, id`,
    [workspaceId, entity],
  );
  return result.rows;
}
export { fieldSelect };

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
function validDate(value: string) {
  if (!isoDate.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function invalid(def: FieldDef, message: string): never {
  throw new ApiError(400, "VALIDATION", `${def.label}: ${message}`);
}

type Context = { memberIds: Set<string> };

// One value of one field, in the form it is stored. null means "no value".
export function normaliseValue(
  def: FieldDef,
  raw: unknown,
  context: Context,
): unknown {
  if (raw === null || raw === undefined) return null;
  switch (def.type) {
    case "text":
    case "longtext": {
      if (typeof raw !== "string") return invalid(def, "enter text.");
      const text = raw.trim();
      const max = def.type === "text" ? 200 : 5000;
      if (text.length > max)
        return invalid(def, `use at most ${max} characters.`);
      return text || null;
    }
    case "number": {
      if (typeof raw !== "number" || !Number.isFinite(raw))
        return invalid(def, "enter a number.");
      const decimals = def.options.decimals ?? 2;
      const scaled = Number(raw.toFixed(decimals));
      if (Math.abs(scaled) > 1e12)
        return invalid(def, "the number is too large.");
      return scaled;
    }
    case "money": {
      const parsed = z
        .strictObject({
          amountMinor: z.number().int().min(0).max(1e13),
          currency: currencyCode,
        })
        .safeParse(raw);
      if (!parsed.success) return invalid(def, "enter an amount and currency.");
      return parsed.data;
    }
    case "date":
      if (typeof raw !== "string" || !validDate(raw))
        return invalid(def, "enter a valid date.");
      return raw;
    case "checkbox":
      if (typeof raw !== "boolean") return invalid(def, "must be on or off.");
      return raw;
    case "choice":
    case "multichoice": {
      const known = new Set(
        (def.options.choices ?? []).filter((c) => !c.archived).map((c) => c.id),
      );
      if (def.type === "choice") {
        if (typeof raw !== "string" || !known.has(raw))
          return invalid(def, "pick one of the choices.");
        return raw;
      }
      if (
        !Array.isArray(raw) ||
        raw.some((id) => typeof id !== "string" || !known.has(id))
      )
        return invalid(def, "pick from the choices.");
      const unique = [...new Set(raw as string[])];
      return unique.length ? unique : null;
    }
    case "url": {
      if (typeof raw !== "string") return invalid(def, "enter a web address.");
      const text = raw.trim();
      if (!text) return null;
      try {
        const url = new URL(text);
        if (!["http:", "https:"].includes(url.protocol) || text.length > 500)
          throw new Error();
      } catch {
        return invalid(
          def,
          "enter a web address starting with http:// or https://.",
        );
      }
      return text;
    }
    case "email": {
      if (typeof raw !== "string")
        return invalid(def, "enter an email address.");
      const text = raw.trim();
      if (!text) return null;
      if (text.length > 254 || !z.email().safeParse(text).success)
        return invalid(def, "enter a valid email address.");
      return text;
    }
    case "phone": {
      if (typeof raw !== "string") return invalid(def, "enter a phone number.");
      const text = raw.trim();
      if (text.length > 50) return invalid(def, "use at most 50 characters.");
      return text || null;
    }
    case "user":
      if (typeof raw !== "string" || !context.memberIds.has(raw))
        return invalid(def, "pick a member of this workspace.");
      return raw;
  }
}

async function memberIdSet(client: PoolClient, workspaceId: string) {
  const result = await client.query<{ user_id: string }>(
    "select user_id from public.workspace_members where workspace_id = $1",
    [workspaceId],
  );
  return new Set(result.rows.map((row) => row.user_id));
}

export const customInputSchema = z
  .record(z.string().max(40), z.unknown())
  .refine((value) => Object.keys(value).length <= 100, "Too many fields.");

/**
 * Turns what a client sent into what is stored. `existing` is the record's current values
 * (empty for a new record). Active fields are replaced by the input; archived fields keep
 * their stored value and cannot be written.
 */
export async function validateCustom(
  client: PoolClient,
  workspaceId: string,
  defs: FieldDef[],
  input: CustomValues | undefined,
  existing: CustomValues,
  mode: "create" | "update",
): Promise<CustomValues> {
  if (input === undefined) {
    // Creating without values still applies defaults and required rules.
    if (mode === "update") return existing;
    input = {};
  }
  // Plain copies without a prototype, so a field called "constructor" is just a key.
  input = Object.assign(Object.create(null), input) as CustomValues;
  existing = Object.assign(Object.create(null), existing) as CustomValues;
  const byKey = new Map(defs.map((def) => [def.key, def]));
  for (const key of Object.keys(input))
    if (!byKey.has(key))
      throw new ApiError(400, "VALIDATION", `Unknown field "${key}".`);
  const context: Context = {
    memberIds: defs.some((d) => d.type === "user" && !d.archivedAt)
      ? await memberIdSet(client, workspaceId)
      : new Set(),
  };
  const next = Object.create(null) as CustomValues;
  for (const def of defs) {
    if (def.archivedAt) {
      if (
        def.key in input &&
        JSON.stringify(input[def.key]) !==
          JSON.stringify(existing[def.key] ?? null)
      )
        throw new ApiError(
          400,
          "VALIDATION",
          `${def.label} is archived and cannot be changed.`,
        );
      if (existing[def.key] !== undefined) next[def.key] = existing[def.key];
      continue;
    }
    let value: unknown;
    // A value that is sent back unchanged stays, even if its choice was archived
    // or its person left since; only a changed value is checked again.
    if (
      mode === "update" &&
      def.key in input &&
      existing[def.key] !== undefined &&
      JSON.stringify(input[def.key]) === JSON.stringify(existing[def.key])
    )
      value = existing[def.key];
    else if (def.key in input)
      value = normaliseValue(def, input[def.key], context);
    else if (
      mode === "create" &&
      def.defaultValue !== null &&
      def.defaultValue !== undefined
    )
      value = normaliseValue(def, def.defaultValue, context);
    else value = mode === "update" ? (existing[def.key] ?? null) : null;
    // Making a field required later must not block edits to other fields.
    if (
      def.required &&
      value === null &&
      (mode === "create" || def.key in input)
    )
      throw new ApiError(400, "VALIDATION", `${def.label} is required.`);
    if (value !== null) next[def.key] = value;
  }
  return next;
}

// Which fields differ, for the timeline. Values are kept short.
export function changedFields(
  defs: FieldDef[],
  before: CustomValues,
  after: CustomValues,
) {
  before = Object.assign(Object.create(null), before) as CustomValues;
  after = Object.assign(Object.create(null), after) as CustomValues;
  return defs
    .filter(
      (def) =>
        JSON.stringify(before[def.key] ?? null) !==
        JSON.stringify(after[def.key] ?? null),
    )
    .map((def) => ({
      key: def.key,
      label: def.label,
      from: before[def.key] ?? null,
      to: after[def.key] ?? null,
    }));
}
