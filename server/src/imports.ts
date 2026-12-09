import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { WorkspaceAccess } from "./workspace-access.js";

const maxRows = 1000;
const text = (max: number) => z.string().max(max);
const companyRow = z.strictObject({
  name: text(500),
  domain: text(500),
  industry: text(500),
  notes: text(6000),
});
const contactRow = z.strictObject({
  name: text(500),
  email: text(500),
  phone: text(500),
  jobTitle: text(500),
  notes: text(6000),
  companyName: text(500),
});
const options = {
  dryRun: z.boolean(),
  duplicates: z.enum(["skip", "import"]),
};
const companyBody = z.strictObject({
  rows: z.array(companyRow).min(1).max(maxRows),
  ...options,
});
const contactBody = z.strictObject({
  rows: z.array(contactRow).min(1).max(maxRows),
  ...options,
});

export type RowStatus =
  | { index: number; status: "create" }
  | { index: number; status: "duplicate" | "invalid"; reason: string };

const domainPattern = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;
const clean = (value: string) => value.trim();
const key = (value: string) => value.trim().toLowerCase();

// Accepts "https://www.Example.com/about" and keeps "example.com".
export function normalizeDomain(value: string) {
  const host = value
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .split(/[/?#]/)[0]
    ?.replace(/:\d+$/, "");
  return host ?? "";
}

type Counted = {
  rows: RowStatus[];
  create: number;
  duplicate: number;
  invalid: number;
};
function summarize(rows: RowStatus[]): Counted {
  const count = (status: string) =>
    rows.filter((row) => row.status === status).length;
  return {
    rows,
    create: count("create"),
    duplicate: count("duplicate"),
    invalid: count("invalid"),
  };
}

export function registerImportRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const base = "/api/workspaces/:workspaceId/imports";
  type Params = { Params: { workspaceId: string } };

  app.post<Params>(`${base}/companies`, async (request) =>
    access(request, request.params.workspaceId, async (client) => {
      const input = companyBody.parse(request.body);
      const workspaceId = request.params.workspaceId;
      const rows = input.rows.map((row) => ({
        name: clean(row.name),
        domain: normalizeDomain(row.domain),
        industry: clean(row.industry),
        notes: row.notes,
      }));
      const existing = await client.query<{
        name: string;
        domain: string | null;
      }>(
        `select lower(name) as name, lower(domain) as domain from public.companies
         where workspace_id = $1 and (lower(name) = any($2) or lower(domain) = any($3))`,
        [
          workspaceId,
          rows.map((row) => key(row.name)),
          rows.map((row) => row.domain).filter(Boolean),
        ],
      );
      const names = new Set(existing.rows.map((row) => row.name));
      const domains = new Set(
        existing.rows.flatMap((row) => (row.domain ? [row.domain] : [])),
      );
      const statuses: RowStatus[] = [];
      const toInsert: typeof rows = [];
      rows.forEach((row, index) => {
        if (!row.name)
          return statuses.push({
            index,
            status: "invalid",
            reason: "Name is required.",
          });
        if (row.name.length > 100)
          return statuses.push({
            index,
            status: "invalid",
            reason: "Name is longer than 100 characters.",
          });
        if (
          row.domain &&
          (row.domain.length > 253 || !domainPattern.test(row.domain))
        )
          return statuses.push({
            index,
            status: "invalid",
            reason: "Website is not a valid domain.",
          });
        if (row.industry.length > 100)
          return statuses.push({
            index,
            status: "invalid",
            reason: "Industry is longer than 100 characters.",
          });
        if (row.notes.length > 5000)
          return statuses.push({
            index,
            status: "invalid",
            reason: "Notes are longer than 5000 characters.",
          });
        const duplicateOf = names.has(key(row.name))
          ? "A company with this name already exists."
          : row.domain && domains.has(row.domain)
            ? "A company with this website already exists."
            : null;
        names.add(key(row.name));
        if (row.domain) domains.add(row.domain);
        if (duplicateOf && input.duplicates === "skip")
          return statuses.push({
            index,
            status: "duplicate",
            reason: duplicateOf,
          });
        statuses.push({ index, status: "create" });
        toInsert.push(row);
      });
      const summary = summarize(statuses);
      if (input.dryRun || toInsert.length === 0)
        return { ...summary, created: 0 };
      await client.query(
        `insert into public.companies (workspace_id, name, domain, industry, notes)
         select $1, name, nullif(domain, ''), nullif(industry, ''), notes
         from unnest($2::text[], $3::text[], $4::text[], $5::text[]) as t(name, domain, industry, notes)`,
        [
          workspaceId,
          toInsert.map((row) => row.name),
          toInsert.map((row) => row.domain),
          toInsert.map((row) => row.industry),
          toInsert.map((row) => row.notes),
        ],
      );
      return { ...summary, created: toInsert.length };
    }),
  );

  app.post<Params>(`${base}/contacts`, async (request) =>
    access(request, request.params.workspaceId, async (client) => {
      const input = contactBody.parse(request.body);
      const workspaceId = request.params.workspaceId;
      const rows = input.rows.map((row) => ({
        name: clean(row.name),
        email: clean(row.email),
        phone: clean(row.phone),
        jobTitle: clean(row.jobTitle),
        notes: row.notes,
        companyName: clean(row.companyName),
      }));
      const existing = await client.query<{ email: string }>(
        `select lower(email) as email from public.contacts
         where workspace_id = $1 and lower(email) = any($2)`,
        [workspaceId, rows.map((row) => key(row.email)).filter(Boolean)],
      );
      const emails = new Set(existing.rows.map((row) => row.email));
      const companies = await client.query<{ id: string; name: string }>(
        `select id, lower(name) as name from public.companies
         where workspace_id = $1 and archived_at is null and lower(name) = any($2)`,
        [workspaceId, rows.map((row) => key(row.companyName)).filter(Boolean)],
      );
      const companyIds = new Map(
        companies.rows.map((row) => [row.name, row.id]),
      );
      const statuses: RowStatus[] = [];
      const toInsert: typeof rows = [];
      rows.forEach((row, index) => {
        if (!row.name)
          return statuses.push({
            index,
            status: "invalid",
            reason: "Name is required.",
          });
        if (row.name.length > 100)
          return statuses.push({
            index,
            status: "invalid",
            reason: "Name is longer than 100 characters.",
          });
        if (
          row.email &&
          (row.email.length > 254 || !z.email().safeParse(row.email).success)
        )
          return statuses.push({
            index,
            status: "invalid",
            reason: "Email address is not valid.",
          });
        if (row.phone.length > 50)
          return statuses.push({
            index,
            status: "invalid",
            reason: "Phone is longer than 50 characters.",
          });
        if (row.jobTitle.length > 100)
          return statuses.push({
            index,
            status: "invalid",
            reason: "Job title is longer than 100 characters.",
          });
        if (row.companyName.length > 100)
          return statuses.push({
            index,
            status: "invalid",
            reason: "Company name is longer than 100 characters.",
          });
        if (row.notes.length > 5000)
          return statuses.push({
            index,
            status: "invalid",
            reason: "Notes are longer than 5000 characters.",
          });
        const isDuplicate = row.email !== "" && emails.has(key(row.email));
        if (row.email) emails.add(key(row.email));
        if (isDuplicate && input.duplicates === "skip")
          return statuses.push({
            index,
            status: "duplicate",
            reason: "A contact with this email already exists.",
          });
        statuses.push({ index, status: "create" });
        toInsert.push(row);
      });
      const missing = new Map<string, string>();
      for (const row of toInsert)
        if (row.companyName && !companyIds.has(key(row.companyName)))
          missing.set(key(row.companyName), row.companyName);
      const summary = {
        ...summarize(statuses),
        companiesToCreate: missing.size,
      };
      if (input.dryRun || toInsert.length === 0)
        return { ...summary, created: 0, companiesCreated: 0 };
      if (missing.size) {
        const made = await client.query<{ id: string; name: string }>(
          `insert into public.companies (workspace_id, name)
           select $1, name from unnest($2::text[]) as t(name)
           returning id, lower(name) as name`,
          [workspaceId, [...missing.values()]],
        );
        for (const row of made.rows) companyIds.set(row.name, row.id);
      }
      await client.query(
        `insert into public.contacts (workspace_id, company_id, name, email, phone, job_title, notes)
         select $1, t.company_id, t.name, nullif(t.email, ''), nullif(t.phone, ''), nullif(t.job_title, ''), t.notes
         from unnest($2::uuid[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[])
           as t(company_id, name, email, phone, job_title, notes)`,
        [
          workspaceId,
          toInsert.map((row) => companyIds.get(key(row.companyName)) ?? null),
          toInsert.map((row) => row.name),
          toInsert.map((row) => row.email),
          toInsert.map((row) => row.phone),
          toInsert.map((row) => row.jobTitle),
          toInsert.map((row) => row.notes),
        ],
      );
      return {
        ...summary,
        created: toInsert.length,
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

  app.get<Params & { Params: { workspaceId: string; kind: string } }>(
    "/api/workspaces/:workspaceId/exports/:kind",
    async (request, reply) => {
      const { kind } = request.params;
      if (kind !== "companies" && kind !== "contacts")
        return reply
          .code(404)
          .send({ error: "NOT_FOUND", message: "Unknown export." });
      const csv = await access(
        request,
        request.params.workspaceId,
        async (client) => {
          if (kind === "companies") {
            const result = await client.query(
              `select name, coalesce(domain, '') as domain, coalesce(industry, '') as industry,
                    coalesce(notes, '') as notes, archived_at is not null as archived
             from public.companies where workspace_id = $1 order by lower(name), id`,
              [request.params.workspaceId],
            );
            return toCsv(
              ["Name", "Website", "Industry", "Notes", "Archived"],
              result.rows.map((r) => [
                r.name,
                r.domain,
                r.industry,
                r.notes,
                r.archived ? "yes" : "no",
              ]),
            );
          }
          const result = await client.query(
            `select c.name, coalesce(c.email, '') as email, coalesce(c.phone, '') as phone,
                  coalesce(c.job_title, '') as job_title, co.name as company, c.notes,
                  c.archived_at is not null as archived
           from public.contacts c left join public.companies co
             on co.workspace_id = c.workspace_id and co.id = c.company_id
           where c.workspace_id = $1 order by lower(c.name), c.id`,
            [request.params.workspaceId],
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
            ],
            result.rows.map((r) => [
              r.name,
              r.email,
              r.phone,
              r.job_title,
              r.company,
              r.notes,
              r.archived ? "yes" : "no",
            ]),
          );
        },
      );
      return reply
        .header("content-type", "text/csv; charset=utf-8")
        .header("content-disposition", `attachment; filename="${kind}.csv"`)
        .header("cache-control", "no-store")
        .send(csv);
    },
  );
}
