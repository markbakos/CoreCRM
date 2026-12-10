import { ApiError } from "./http-errors.js";
import type { FastifyInstance } from "fastify";
import { matchingIds } from "./query.js";
import type { Filter } from "./filters.js";
import { recordActivity } from "./activities.js";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import {
  loadFieldDefs,
  validateCustom,
  changedFields,
  type CustomValues,
  type FieldDef,
} from "./custom-values.js";
import {
  maxMethods,
  methodsSchema,
  normaliseEmail,
  normalisePhone,
} from "./contact-methods.js";
import type { WorkspaceAccess } from "./roles.js";

export const maxImportRows = 10_000;
const maxRows = maxImportRows;
// 10,000 rows with a few columns each fit comfortably in a few megabytes.
const importBodyLimit = 16 * 1024 * 1024;
const text = (max: number) => z.string().max(max);
const companyRow = z.strictObject({
  name: text(500),
  domain: text(500),
  industry: text(500),
  notes: text(6000),
  custom: z.record(z.string().max(60), text(1000)).default({}),
});
const contactRow = z.strictObject({
  name: text(500),
  email: text(500),
  phone: text(500),
  jobTitle: text(500),
  notes: text(6000),
  companyName: text(500),
  emails: z.array(text(254)).max(10).default([]),
  phones: z.array(text(254)).max(10).default([]),
  custom: z.record(z.string().max(60), text(1000)).default({}),
});
const options = {
  dryRun: z.boolean(),
  // What to do when a row matches a record that exists: skip it or add it anyway.
  duplicates: z.enum(["skip", "import"]),
  // create: only new records. update: only change matches. upsert: both.
  mode: z.enum(["create", "update", "upsert"]).default("create"),
};
const companyBody = z.strictObject({
  rows: z.array(companyRow).min(1).max(maxRows),
  ...options,
});
const contactBody = z.strictObject({
  rows: z.array(contactRow).min(1).max(maxRows),
  ...options,
});

type RowStatus =
  | { index: number; status: "create" | "update" }
  | {
      index: number;
      status: "duplicate" | "invalid" | "missing";
      reason: string;
    };

const domainPattern = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;
const clean = (value: string) => value.trim();
const key = (value: string) => value.trim().toLowerCase();

// Accepts "https://www.Example.com/about" and keeps "example.com".
function normalizeDomain(value: string) {
  const host = value
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#]/)[0]
    ?.replace(/:\d+$/, "");
  return host ?? "";
}

type Limit = readonly [value: string, max: number, message: string];
/** The first message whose text is over its limit, or null. */
function firstTooLong(limits: readonly Limit[]) {
  return limits.find(([value, max]) => value.length > max)?.[2] ?? null;
}

type CompanyDraft = {
  name: string;
  domain: string;
  industry: string;
  notes: string;
};
function companyProblem(row: CompanyDraft) {
  if (!row.name) return "Name is required.";
  return (
    firstTooLong([[row.name, 100, "Name is longer than 100 characters."]]) ??
    (row.domain && (row.domain.length > 253 || !domainPattern.test(row.domain))
      ? "Website is not a valid domain."
      : null) ??
    firstTooLong([
      [row.industry, 100, "Industry is longer than 100 characters."],
      [row.notes, 5000, "Notes are longer than 5000 characters."],
    ])
  );
}

type ContactDraft = {
  emails: string[];
  phones: string[];
  name: string;
  email: string;
  phone: string;
  jobTitle: string;
  companyName: string;
  notes: string;
};
function contactProblem(row: ContactDraft) {
  if (!row.name) return "Name is required.";
  return (
    firstTooLong([[row.name, 100, "Name is longer than 100 characters."]]) ??
    (row.email &&
    (row.email.length > 254 || !z.email().safeParse(row.email).success)
      ? "Email address is not valid."
      : null) ??
    firstTooLong([
      [row.phone, 50, "Phone is longer than 50 characters."],
      [row.jobTitle, 100, "Job title is longer than 100 characters."],
      [row.companyName, 100, "Company name is longer than 100 characters."],
      [row.notes, 5000, "Notes are longer than 5000 characters."],
    ]) ??
    (row.emails.length + row.phones.length > maxMethods
      ? `A contact can have at most ${maxMethods} extra emails and phones.`
      : null) ??
    (row.phones.some((phone) => phone.length > 50 || !/\d/.test(phone))
      ? "An extra phone number is not valid."
      : null)
  );
}

type Counted = {
  rows: RowStatus[];
  create: number;
  update: number;
  duplicate: number;
  invalid: number;
  missing: number;
};
function summarize(rows: RowStatus[]): Counted {
  const count = (status: string) =>
    rows.filter((row) => row.status === status).length;
  return {
    rows,
    create: count("create"),
    update: count("update"),
    duplicate: count("duplicate"),
    invalid: count("invalid"),
    missing: count("missing"),
  };
}

// ---- Custom field cells: text from a spreadsheet to the value a field stores ----

const minorDigits = (currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
    .maximumFractionDigits ?? 2;

type Lookups = {
  defaultCurrency: string;
  members: { id: string; email: string; name: string }[];
};

function valueFromCell(def: FieldDef, cell: string, lookups: Lookups): unknown {
  const text = cell.trim();
  if (!text) return null;
  const fail = (message: string): never => {
    throw new Error(`${def.label}: ${message}`);
  };
  switch (def.type) {
    case "number": {
      const n = Number(text.replaceAll(",", ""));
      return Number.isFinite(n) ? n : fail("enter a number.");
    }
    case "money": {
      const n = Number(text.replaceAll(",", ""));
      if (!Number.isFinite(n) || n < 0) return fail("enter an amount.");
      const currency = def.options.currency ?? lookups.defaultCurrency;
      return {
        amountMinor: Math.round(n * 10 ** minorDigits(currency)),
        currency,
      };
    }
    case "checkbox":
      if (/^(yes|y|true|1|on)$/i.test(text)) return true;
      if (/^(no|n|false|0|off)$/i.test(text)) return false;
      return fail("use yes or no.");
    case "date":
      return /^\d{4}-\d{2}-\d{2}$/.test(text)
        ? text
        : fail("use the form YYYY-MM-DD.");
    case "choice":
    case "multichoice": {
      const choices = (def.options.choices ?? []).filter((c) => !c.archived);
      const find = (part: string) =>
        choices.find(
          (c) =>
            c.id === part.toLowerCase() ||
            c.label.toLowerCase() === part.toLowerCase(),
        )?.id ?? fail(`"${part}" is not one of the choices.`);
      if (def.type === "choice") return find(text);
      return text
        .split(/[;,]/)
        .map((part) => part.trim())
        .filter(Boolean)
        .map(find);
    }
    case "user": {
      const lower = text.toLowerCase();
      const member = lookups.members.find(
        (m) =>
          m.email.toLowerCase() === lower || m.name.toLowerCase() === lower,
      );
      return member?.id ?? fail(`"${text}" is not a member of this workspace.`);
    }
    default:
      return text;
  }
}

// The spreadsheet text for a stored value: the form the importer reads back.
function cellFromValue(def: FieldDef, value: unknown, lookups: Lookups) {
  if (value === null || value === undefined) return "";
  const label = (id: unknown) =>
    def.options.choices?.find((c) => c.id === id)?.label ?? String(id);
  switch (def.type) {
    case "money": {
      const { amountMinor, currency } = value as {
        amountMinor: number;
        currency: string;
      };
      return (amountMinor / 10 ** minorDigits(currency)).toFixed(
        minorDigits(currency),
      );
    }
    case "checkbox":
      return value ? "yes" : "no";
    case "choice":
      return label(value);
    case "multichoice":
      return (value as unknown[]).map(label).join("; ");
    case "user":
      return lookups.members.find((m) => m.id === value)?.email ?? "";
    default:
      return String(value);
  }
}

// Reads a row's custom cells. Cells are matched to fields by key or by label.
function customFromCells(
  defs: FieldDef[],
  cells: Record<string, string>,
  lookups: Lookups,
) {
  const values: CustomValues = {};
  for (const [name, cell] of Object.entries(cells)) {
    const def = defs.find(
      (d) =>
        !d.archivedAt &&
        (d.key === name || d.label.toLowerCase() === name.toLowerCase()),
    );
    if (!def) throw new Error(`There is no custom field "${name}".`);
    if (!cell.trim()) continue; // an empty cell never erases a value
    values[def.key] = valueFromCell(def, cell, lookups);
  }
  return values;
}

async function loadLookups(
  client: PoolClient,
  workspaceId: string,
): Promise<Lookups> {
  const [workspace, members] = await Promise.all([
    client.query<{ default_currency: string }>(
      "select default_currency from public.workspaces where id = $1",
      [workspaceId],
    ),
    client.query<{ id: string; email: string; name: string }>(
      `select u.id, u.email, u.name from public.workspace_members m join public.auth_users u on u.id = m.user_id where m.workspace_id = $1`,
      [workspaceId],
    ),
  ]);
  return {
    defaultCurrency: workspace.rows[0]!.default_currency,
    members: members.rows,
  };
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "This row could not be read.";

// Emails and phone numbers given in extra columns, checked and de-duplicated.
function extraMethods(row: {
  email: string;
  phone: string;
  emails: string[];
  phones: string[];
}) {
  const methods: z.infer<typeof methodsSchema> = [];
  const seen = new Set([
    ...(row.email ? [`email:${normaliseEmail(row.email)}`] : []),
    ...(row.phone ? [`phone:${normalisePhone(row.phone)}`] : []),
  ]);
  for (const [kind, values] of [
    ["email", row.emails],
    ["phone", row.phones],
  ] as const)
    for (const value of values.map(clean).filter(Boolean)) {
      const normalised =
        kind === "email" ? normaliseEmail(value) : normalisePhone(value);
      if (seen.has(`${kind}:${normalised}`)) continue;
      seen.add(`${kind}:${normalised}`);
      methods.push({ kind, label: "work", value });
    }
  return methods;
}

export function registerImportRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const base = "/api/workspaces/:workspaceId/imports";
  type Params = { Params: { workspaceId: string } };
  const routeOptions = { bodyLimit: importBodyLimit };

  type ViewConfig = {
    filter?: Filter;
    q?: string;
    archived?: "exclude" | "include" | "only";
  };
  // What to do with one row, given what it matched: the same rules for companies and contacts.
  const decide = (
    mode: "create" | "update" | "upsert",
    duplicates: "skip" | "import",
    match: { pending: boolean; ambiguous?: boolean } | undefined,
  ) => {
    if (mode === "create")
      return match && duplicates === "skip" ? "duplicate" : "create";
    if (match?.pending) return "earlier";
    if (match?.ambiguous) return "ambiguous";
    if (match) return "update";
    return mode === "update" ? "missing" : "create";
  };
  type Known = {
    id: string;
    custom: CustomValues;
    pending: boolean;
    ambiguous?: boolean;
  };
  // Two different records under one key: updating either would be a guess.
  const remember = (known: Map<string, Known>, key: string, entry: Known) => {
    const before = known.get(key);
    known.set(
      key,
      before && before.id !== entry.id ? { ...before, ambiguous: true } : entry,
    );
  };

  app.post<Params>(`${base}/companies`, routeOptions, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const input = companyBody.parse(request.body);
      const workspaceId = request.params.workspaceId;
      const defs = await loadFieldDefs(client, workspaceId, "company");
      // Updating by import leaves the same trail as editing by hand.
      const logChanges = async (
        entity: "company" | "contact",
        id: string,
        before: CustomValues,
        after: CustomValues,
      ) => {
        for (const change of changedFields(defs, before, after))
          await recordActivity(
            client,
            workspaceId,
            member.userId,
            { type: entity, id },
            "field_changed",
            change,
          );
      };
      const lookups = await loadLookups(client, workspaceId);
      const rows = input.rows.map((row) => ({
        name: clean(row.name),
        domain: normalizeDomain(row.domain),
        industry: clean(row.industry),
        notes: row.notes,
        cells: row.custom,
      }));
      const existing = await client.query<{
        id: string;
        name: string;
        domain: string | null;
        custom: CustomValues;
      }>(
        `select id, lower(name) as name, lower(domain) as domain, custom from public.companies
         where workspace_id = $1 and archived_at is null and (lower(name) = any($2) or lower(domain) = any($3))`,
        [
          workspaceId,
          rows.map((row) => key(row.name)),
          rows.map((row) => row.domain).filter(Boolean),
        ],
      );
      const known = new Map<string, Known>();
      for (const row of existing.rows) {
        const entry = { id: row.id, custom: row.custom, pending: false };
        remember(known, `n:${row.name}`, entry);
        if (row.domain) remember(known, `d:${row.domain}`, entry);
      }
      const statuses: RowStatus[] = [];
      const toInsert: {
        id: string;
        row: (typeof rows)[number];
        custom: CustomValues;
      }[] = [];
      const toUpdate: {
        id: string;
        row: (typeof rows)[number];
        custom: CustomValues;
        before: CustomValues;
      }[] = [];
      for (const [index, row] of rows.entries()) {
        const skip = (
          status: "invalid" | "duplicate" | "missing",
          reason: string,
        ) => statuses.push({ index, status, reason });
        const problem = companyProblem(row);
        if (problem) {
          skip("invalid", problem);
          continue;
        }
        try {
          const cells = customFromCells(defs, row.cells, lookups);
          const match =
            (row.domain ? known.get(`d:${row.domain}`) : undefined) ??
            known.get(`n:${key(row.name)}`);
          const register = (entry: Known) => {
            if (!known.has(`n:${key(row.name)}`))
              known.set(`n:${key(row.name)}`, entry);
            if (row.domain && !known.has(`d:${row.domain}`))
              known.set(`d:${row.domain}`, entry);
          };
          const create = async () => {
            const id = randomUUID();
            const custom = await validateCustom(
              client,
              workspaceId,
              defs,
              cells,
              {},
              "create",
            );
            register({ id, custom, pending: true });
            toInsert.push({ id, row, custom });
            statuses.push({ index, status: "create" });
          };
          const plan = decide(input.mode, input.duplicates, match);
          if (plan === "duplicate")
            skip(
              "duplicate",
              row.domain && known.has(`d:${row.domain}`)
                ? "A company with this website already exists."
                : "A company with this name already exists.",
            );
          else if (plan === "create") await create();
          else if (plan === "earlier")
            skip("duplicate", "This company appears earlier in the file.");
          else if (plan === "ambiguous")
            skip("duplicate", "More than one company matches this row.");
          else if (plan === "update") {
            const custom = await validateCustom(
              client,
              workspaceId,
              defs,
              cells,
              match!.custom,
              "update",
            );
            toUpdate.push({
              id: match!.id,
              row,
              custom,
              before: match!.custom,
            });
            match!.pending = true;
            statuses.push({ index, status: "update" });
          } else
            skip("missing", "No company with this name or website exists.");
        } catch (error) {
          skip("invalid", messageOf(error));
        }
      }
      const summary = summarize(statuses);
      if (input.dryRun) return { ...summary, created: 0, updated: 0 };
      if (toInsert.length)
        await client.query(
          `insert into public.companies (id, workspace_id, name, domain, industry, notes, custom)
           select t.id, $1, t.name, nullif(t.domain, ''), nullif(t.industry, ''), t.notes, t.custom::jsonb
           from unnest($2::uuid[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[])
             as t(id, name, domain, industry, notes, custom)`,
          [
            workspaceId,
            toInsert.map((r) => r.id),
            toInsert.map((r) => r.row.name),
            toInsert.map((r) => r.row.domain),
            toInsert.map((r) => r.row.industry),
            toInsert.map((r) => r.row.notes),
            toInsert.map((r) => JSON.stringify(r.custom)),
          ],
        );
      // Blank cells keep what is there; filled cells replace it.
      for (const { id, row, custom, before } of toUpdate) {
        await client.query(
          `update public.companies set name = $3, domain = coalesce(nullif($4, ''), domain),
             industry = coalesce(nullif($5, ''), industry), notes = case when $6 = '' then notes else $6 end,
             custom = $7
           where workspace_id = $1 and id = $2`,
          [
            workspaceId,
            id,
            row.name,
            row.domain,
            row.industry,
            row.notes,
            JSON.stringify(custom),
          ],
        );
        await logChanges("company", id, before, custom);
      }
      return { ...summary, created: toInsert.length, updated: toUpdate.length };
    }),
  );

  app.post<Params>(`${base}/contacts`, routeOptions, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const input = contactBody.parse(request.body);
      const workspaceId = request.params.workspaceId;
      const defs = await loadFieldDefs(client, workspaceId, "contact");
      // Updating by import leaves the same trail as editing by hand.
      const logChanges = async (
        entity: "company" | "contact",
        id: string,
        before: CustomValues,
        after: CustomValues,
      ) => {
        for (const change of changedFields(defs, before, after))
          await recordActivity(
            client,
            workspaceId,
            member.userId,
            { type: entity, id },
            "field_changed",
            change,
          );
      };
      const lookups = await loadLookups(client, workspaceId);
      const rows = input.rows.map((row) => ({
        name: clean(row.name),
        email: clean(row.email),
        phone: clean(row.phone),
        jobTitle: clean(row.jobTitle),
        notes: row.notes,
        companyName: clean(row.companyName),
        methods: [] as z.infer<typeof methodsSchema>,
        emails: row.emails.map(clean).filter(Boolean),
        phones: row.phones.map(clean).filter(Boolean),
        cells: row.custom,
      }));
      for (const row of rows) row.methods = extraMethods(row);
      const addresses = (row: (typeof rows)[number]) =>
        [row.email, ...row.emails].filter(Boolean).map(normaliseEmail);
      const wanted = [...new Set(rows.flatMap(addresses))];
      const existing = await client.query<{
        id: string;
        email: string;
        custom: CustomValues;
      }>(
        `select k.id, lower(k.email) as email, k.custom from public.contacts k
           where k.workspace_id = $1 and k.archived_at is null and lower(k.email) = any($2)
         union all
         select k.id, m.value_normalized, k.custom from public.contact_methods m
           join public.contacts k on k.workspace_id = m.workspace_id and k.id = m.contact_id
           where m.workspace_id = $1 and k.archived_at is null and m.kind = 'email' and m.value_normalized = any($2)`,
        [workspaceId, wanted],
      );
      const known = new Map<string, Known>();
      for (const row of existing.rows)
        remember(known, row.email, {
          id: row.id,
          custom: row.custom,
          pending: false,
        });
      const companies = await client.query<{ id: string; name: string }>(
        `select id, lower(name) as name from public.companies
         where workspace_id = $1 and archived_at is null and lower(name) = any($2)`,
        [workspaceId, rows.map((row) => key(row.companyName)).filter(Boolean)],
      );
      const companyIds = new Map(
        companies.rows.map((row) => [row.name, row.id]),
      );
      const statuses: RowStatus[] = [];
      const toInsert: {
        id: string;
        row: (typeof rows)[number];
        custom: CustomValues;
      }[] = [];
      const toUpdate: {
        id: string;
        row: (typeof rows)[number];
        custom: CustomValues;
        before: CustomValues;
      }[] = [];
      for (const [index, row] of rows.entries()) {
        const skip = (
          status: "invalid" | "duplicate" | "missing",
          reason: string,
        ) => statuses.push({ index, status, reason });
        const problem =
          contactProblem(row) ??
          row.emails
            .map((e) =>
              z.email().safeParse(e).success
                ? null
                : `${e} is not a valid email address.`,
            )
            .find(Boolean) ??
          null;
        if (problem) {
          skip("invalid", problem);
          continue;
        }
        try {
          const cells = customFromCells(defs, row.cells, lookups);
          const mine = addresses(row);
          const found = mine.flatMap((a) => known.get(a) ?? []);
          const match =
            new Set(found.map((m) => m.id)).size > 1
              ? { ...found[0]!, ambiguous: true }
              : found[0];
          const create = async () => {
            const id = randomUUID();
            const custom = await validateCustom(
              client,
              workspaceId,
              defs,
              cells,
              {},
              "create",
            );
            for (const a of mine) known.set(a, { id, custom, pending: true });
            toInsert.push({ id, row, custom });
            statuses.push({ index, status: "create" });
          };
          const plan = decide(input.mode, input.duplicates, match);
          if (plan === "duplicate")
            skip("duplicate", "A contact with this email already exists.");
          else if (plan === "create") await create();
          else if (plan === "earlier")
            skip("duplicate", "This contact appears earlier in the file.");
          else if (plan === "ambiguous")
            skip("duplicate", "More than one contact matches this row.");
          else if (plan === "update") {
            const custom = await validateCustom(
              client,
              workspaceId,
              defs,
              cells,
              match!.custom,
              "update",
            );
            // A contact's deals must stay with its company.
            if (row.companyName) {
              const blocked = await client.query(
                `select 1 from public.deals where workspace_id = $1 and contact_id = $2
                   and company_id is distinct from $3::uuid limit 1`,
                [
                  workspaceId,
                  match!.id,
                  companyIds.get(key(row.companyName)) ?? null,
                ],
              );
              if (blocked.rowCount)
                throw new Error(
                  "This contact has deals with another company, so its company cannot change.",
                );
            }
            toUpdate.push({
              id: match!.id,
              row,
              custom,
              before: match!.custom,
            });
            match!.pending = true;
            statuses.push({ index, status: "update" });
          } else skip("missing", "No contact with this email exists.");
        } catch (error) {
          skip("invalid", messageOf(error));
        }
      }
      const missing = new Map<string, string>();
      for (const { row } of [...toInsert, ...toUpdate])
        if (row.companyName && !companyIds.has(key(row.companyName)))
          missing.set(key(row.companyName), row.companyName);
      const summary = {
        ...summarize(statuses),
        companiesToCreate: missing.size,
      };
      if (input.dryRun || (!toInsert.length && !toUpdate.length))
        return { ...summary, created: 0, updated: 0, companiesCreated: 0 };
      if (missing.size) {
        const made = await client.query<{ id: string; name: string }>(
          `insert into public.companies (workspace_id, name)
           select $1, name from unnest($2::text[]) as t(name)
           returning id, lower(name) as name`,
          [workspaceId, [...missing.values()]],
        );
        for (const row of made.rows) companyIds.set(row.name, row.id);
      }
      if (toInsert.length) {
        await client.query(
          `insert into public.contacts (id, workspace_id, company_id, name, email, phone, job_title, notes, custom)
           select t.id, $1, t.company_id, t.name, nullif(t.email, ''), nullif(t.phone, ''), nullif(t.job_title, ''), t.notes, t.custom::jsonb
           from unnest($2::uuid[], $3::uuid[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::text[])
             as t(id, company_id, name, email, phone, job_title, notes, custom)`,
          [
            workspaceId,
            toInsert.map((r) => r.id),
            toInsert.map((r) => companyIds.get(key(r.row.companyName)) ?? null),
            toInsert.map((r) => r.row.name),
            toInsert.map((r) => r.row.email),
            toInsert.map((r) => r.row.phone),
            toInsert.map((r) => r.row.jobTitle),
            toInsert.map((r) => r.row.notes),
            toInsert.map((r) => JSON.stringify(r.custom)),
          ],
        );
        const flat = toInsert.flatMap((r) =>
          r.row.methods.map((m, i) => ({ contactId: r.id, ...m, position: i })),
        );
        if (flat.length)
          await client.query(
            `insert into public.contact_methods (workspace_id, contact_id, kind, label, value, value_normalized, position)
             select $1, t.contact_id, t.kind, t.label, t.value, t.normalised, t.position
             from unnest($2::uuid[], $3::text[], $4::text[], $5::text[], $6::text[], $7::int[])
               as t(contact_id, kind, label, value, normalised, position)
             on conflict do nothing`,
            [
              workspaceId,
              flat.map((m) => m.contactId),
              flat.map((m) => m.kind),
              flat.map((m) => m.label),
              flat.map((m) => m.value),
              flat.map((m) =>
                m.kind === "email"
                  ? normaliseEmail(m.value)
                  : normalisePhone(m.value),
              ),
              flat.map((m) => m.position),
            ],
          );
      }
      for (const { id, row, custom, before } of toUpdate) {
        await client.query(
          `update public.contacts set name = $3,
             email = coalesce(nullif(email, ''), nullif($4, '')),
             phone = coalesce(nullif(phone, ''), nullif($5, '')),
             job_title = coalesce(nullif($6, ''), job_title),
             notes = case when $7 = '' then notes else $7 end,
             company_id = coalesce($8::uuid, company_id), custom = $9
           where workspace_id = $1 and id = $2`,
          [
            workspaceId,
            id,
            row.name,
            row.email,
            row.phone,
            row.jobTitle,
            row.notes,
            companyIds.get(key(row.companyName)) ?? null,
            JSON.stringify(custom),
          ],
        );
        await logChanges("contact", id, before, custom);
        // Anything the contact did not have yet becomes a further email or number, up to ten.
        const current = await client.query<{
          email: string | null;
          phone: string | null;
          n: number;
        }>(
          `select email, phone, (select count(*)::int from public.contact_methods where workspace_id = $1 and contact_id = $2) as n
           from public.contacts where workspace_id = $1 and id = $2`,
          [workspaceId, id],
        );
        const c = current.rows[0]!;
        const offered = [
          ...(row.email ? [{ kind: "email" as const, value: row.email }] : []),
          ...(row.phone ? [{ kind: "phone" as const, value: row.phone }] : []),
          ...row.methods,
        ];
        let room = 10 - c.n;
        for (const m of offered) {
          const normalised =
            m.kind === "email"
              ? normaliseEmail(m.value)
              : normalisePhone(m.value);
          const primary = m.kind === "email" ? c.email : c.phone;
          if (
            room <= 0 ||
            !normalised ||
            (primary &&
              (m.kind === "email"
                ? normaliseEmail(primary)
                : normalisePhone(primary)) === normalised)
          )
            continue;
          const added = await client.query(
            `insert into public.contact_methods (workspace_id, contact_id, kind, label, value, value_normalized, position)
             values ($1, $2, $3, 'work', $4, $5, $6) on conflict do nothing`,
            [workspaceId, id, m.kind, m.value, normalised, 10 - room],
          );
          if (added.rowCount) room--;
        }
      }
      return {
        ...summary,
        created: toInsert.length,
        updated: toUpdate.length,
        companiesCreated: missing.size,
      };
    }),
  );

  const csvCell = (value: unknown) => {
    const raw = value === null || value === undefined ? "" : String(value);
    // Spreadsheet programs run cells that start with these characters as formulas.
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  const toCsv = (header: string[], rows: unknown[][]) =>
    `﻿${[header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;

  // Columns after the standard ones: custom fields, tags and (contacts) further emails and phones.
  const exportExtras = async (
    client: PoolClient,
    workspaceId: string,
    entity: "company" | "contact",
    rows: { id: string; custom: CustomValues }[],
  ) => {
    const defs = (await loadFieldDefs(client, workspaceId, entity)).filter(
      (def) => !def.archivedAt,
    );
    const lookups = await loadLookups(client, workspaceId);
    const tags = await client.query<{ subject_id: string; name: string }>(
      `select rt.subject_id, t.name from public.record_tags rt
         join public.tags t on t.workspace_id = rt.workspace_id and t.id = rt.tag_id
       where rt.workspace_id = $1 and rt.subject_type = $2 order by t.name`,
      [workspaceId, entity],
    );
    const tagsOf = new Map<string, string[]>();
    for (const row of tags.rows)
      tagsOf.set(row.subject_id, [
        ...(tagsOf.get(row.subject_id) ?? []),
        row.name,
      ]);
    const methodsOf = new Map<string, { kind: string; value: string }[]>();
    if (entity === "contact") {
      const methods = await client.query<{
        contact_id: string;
        kind: string;
        value: string;
      }>(
        `select contact_id, kind, value from public.contact_methods
         where workspace_id = $1 order by position, id`,
        [workspaceId],
      );
      for (const row of methods.rows)
        methodsOf.set(row.contact_id, [
          ...(methodsOf.get(row.contact_id) ?? []),
          row,
        ]);
    }
    const header = [
      ...defs.map((def) => def.label),
      "Tags",
      ...(entity === "contact"
        ? ["Second email", "Third email", "Second phone"]
        : []),
    ];
    return {
      header,
      rows: rows.map((row) => {
        const values = row.custom ?? {};
        const methods = methodsOf.get(row.id) ?? [];
        const emails = methods.filter((m) => m.kind === "email");
        const phones = methods.filter((m) => m.kind === "phone");
        return [
          ...defs.map((def) => cellFromValue(def, values[def.key], lookups)),
          (tagsOf.get(row.id) ?? []).join("; "),
          ...(entity === "contact"
            ? [
                emails[0]?.value ?? "",
                emails[1]?.value ?? "",
                phones[0]?.value ?? "",
              ]
            : []),
        ];
      }),
    };
  };

  app.get<
    Params & {
      Params: { workspaceId: string; kind: string };
      Querystring: { viewId?: string };
    }
  >("/api/workspaces/:workspaceId/exports/:kind", async (request, reply) => {
    const { kind } = request.params;
    if (kind !== "companies" && kind !== "contacts")
      return reply
        .code(404)
        .send({ error: "NOT_FOUND", message: "Unknown export." });
    const csv = await access(
      request,
      request.params.workspaceId,
      async (client, member) => {
        // A saved view exports only the records it shows.
        let only: string[] | null = null;
        if (request.query.viewId) {
          const entity = kind === "companies" ? "company" : "contact";
          const view = (
            await client.query<{ config: ViewConfig }>(
              `select config from public.views where workspace_id = $1 and id = $2 and entity = $3
                   and archived_at is null and (owner_id is null or owner_id = $4)`,
              [
                request.params.workspaceId,
                z.uuid().parse(request.query.viewId),
                entity,
                member.userId,
              ],
            )
          ).rows[0];
          if (!view) throw new ApiError(404, "NOT_FOUND", "View not found.");
          only = await matchingIds(
            client,
            request.params.workspaceId,
            member.userId,
            entity,
            view.config.filter,
            view.config.q,
            view.config.archived ?? "exclude",
            100_000,
          );
        }
        if (kind === "companies") {
          const result = await client.query(
            `select id, name, coalesce(domain, '') as domain, coalesce(industry, '') as industry,
                    coalesce(notes, '') as notes, archived_at is not null as archived, custom
             from public.companies where workspace_id = $1 and ($2::uuid[] is null or id = any($2)) order by lower(name), id`,
            [request.params.workspaceId, only],
          );
          const extra = await exportExtras(
            client,
            request.params.workspaceId,
            "company",
            result.rows,
          );
          return toCsv(
            [
              "Name",
              "Website",
              "Industry",
              "Notes",
              "Archived",
              ...extra.header,
            ],
            result.rows.map((r, i) => [
              r.name,
              r.domain,
              r.industry,
              r.notes,
              r.archived ? "yes" : "no",
              ...extra.rows[i]!,
            ]),
          );
        }
        const result = await client.query(
          `select c.id, c.custom, c.name, coalesce(c.email, '') as email, coalesce(c.phone, '') as phone,
                  coalesce(c.job_title, '') as job_title, co.name as company, c.notes,
                  c.archived_at is not null as archived
           from public.contacts c left join public.companies co
             on co.workspace_id = c.workspace_id and co.id = c.company_id
           where c.workspace_id = $1 and ($2::uuid[] is null or c.id = any($2)) order by lower(c.name), c.id`,
          [request.params.workspaceId, only],
        );
        const extra = await exportExtras(
          client,
          request.params.workspaceId,
          "contact",
          result.rows,
        );
        return toCsv(
          [
            "Name",
            "Email",
            "Phone",
            "Job title",
            "Company",
            "Notes",
            "Archived",
            ...extra.header,
          ],
          result.rows.map((r, i) => [
            r.name,
            r.email,
            r.phone,
            r.job_title,
            r.company,
            r.notes,
            r.archived ? "yes" : "no",
            ...extra.rows[i]!,
          ]),
        );
      },
    );
    return reply
      .header("content-type", "text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="${kind}.csv"`)
      .header("cache-control", "no-store")
      .send(csv);
  });
}
