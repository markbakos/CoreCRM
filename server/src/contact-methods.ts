import type { PoolClient } from "pg";
import { z } from "zod";
import { ApiError } from "./http-errors.js";

export const maxMethods = 10;
export const methodLabels = ["work", "home", "mobile", "other"] as const;

export const methodsSchema = z
  .array(
    z.strictObject({
      kind: z.enum(["email", "phone"]),
      label: z.enum(methodLabels).default("work"),
      value: z.string().trim().min(1).max(254),
    }),
  )
  .max(maxMethods);
export type MethodInput = z.infer<typeof methodsSchema>[number];

// How two spellings of the same address or number are recognised as one.
export function normaliseEmail(value: string) {
  return value.trim().toLowerCase();
}
export function normalisePhone(value: string) {
  const digits = value.replace(/[^\d+]/g, "");
  return digits.startsWith("+")
    ? `+${digits.slice(1).replace(/\+/g, "")}`
    : digits.replace(/\+/g, "");
}
export function normaliseMethod(kind: "email" | "phone", value: string) {
  return kind === "email" ? normaliseEmail(value) : normalisePhone(value);
}

/** Replaces a contact's further emails and phone numbers. The main ones stay on the contact. */
export async function replaceMethods(
  client: PoolClient,
  workspaceId: string,
  contactId: string,
  primary: { email: string; phone: string },
  methods: MethodInput[],
) {
  const seen = new Set<string>([
    ...(primary.email ? [`email:${normaliseEmail(primary.email)}`] : []),
    ...(primary.phone ? [`phone:${normalisePhone(primary.phone)}`] : []),
  ]);
  const rows: {
    kind: string;
    label: string;
    value: string;
    normalised: string;
  }[] = [];
  for (const method of methods) {
    if (method.kind === "email" && !z.email().safeParse(method.value).success)
      throw new ApiError(
        400,
        "VALIDATION",
        `"${method.value}" is not a valid email address.`,
      );
    const normalised = normaliseMethod(method.kind, method.value);
    if (
      !normalised ||
      (method.kind === "phone" && normalised.replace(/\D/g, "").length < 5)
    )
      throw new ApiError(
        400,
        "VALIDATION",
        `"${method.value}" is not a valid phone number.`,
      );
    const key = `${method.kind}:${normalised}`;
    if (seen.has(key))
      throw new ApiError(400, "VALIDATION", `${method.value} is listed twice.`);
    seen.add(key);
    rows.push({
      kind: method.kind,
      label: method.label,
      value: method.value,
      normalised,
    });
  }
  await client.query(
    "delete from public.contact_methods where workspace_id = $1 and contact_id = $2",
    [workspaceId, contactId],
  );
  if (rows.length)
    await client.query(
      `insert into public.contact_methods (workspace_id, contact_id, kind, label, value, value_normalized, position)
       select $1, $2, r.kind, r.label, r.value, r.normalised, r.position - 1
       from unnest($3::text[], $4::text[], $5::text[], $6::text[]) with ordinality as r(kind, label, value, normalised, position)`,
      [
        workspaceId,
        contactId,
        rows.map((r) => r.kind),
        rows.map((r) => r.label),
        rows.map((r) => r.value),
        rows.map((r) => r.normalised),
      ],
    );
}

export const methodsSelect = `coalesce((select json_agg(json_build_object('id', m.id, 'kind', m.kind, 'label', m.label, 'value', m.value) order by m.position, m.created_at)
        from public.contact_methods m where m.workspace_id = contacts.workspace_id and m.contact_id = contacts.id), '[]'::json) as methods`;
