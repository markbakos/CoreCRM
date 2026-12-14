import { randomUUID } from "node:crypto";
import { recordAudit } from "./audit.js";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import { z } from "zod";
import { normaliseOptions, optionsSchema } from "./custom-fields.js";
import {
  normaliseValue,
  type CustomValues,
  type FieldDef,
} from "./custom-values.js";
import { ApiError } from "./http-errors.js";
import { configSchema } from "./views.js";
import { requireAdmin, type WorkspaceAccess } from "./roles.js";

const format = "corecrm-workspace";
const formatVersion = 1;
const importBodyLimit = 128 * 1024 * 1024;

// The row shapes below mirror the tables. Ids are regenerated on import so the same file can
// be loaded into any number of workspaces; people are not carried over.
const exportQueries = {
  pipelines: `select id, name, position, archived_at as "archivedAt", version, created_at as "createdAt" from public.pipelines where workspace_id = $1 order by position, id`,
  stages: `select id, pipeline_id as "pipelineId", name, kind, position from public.pipeline_stages where workspace_id = $1 order by pipeline_id, position, id`,
  customFields: `select id, entity, key, label, type, options, required, default_value as "defaultValue", help, position, pinned, archived_at as "archivedAt", version from public.custom_fields where workspace_id = $1 order by entity, position, id`,
  tags: `select id, name, color from public.tags where workspace_id = $1 order by lower(name)`,
  companies: `select id, name, domain, industry, notes, custom, archived_at as "archivedAt", version, created_at as "createdAt", updated_at as "updatedAt" from public.companies where workspace_id = $1 order by created_at, id`,
  contacts: `select id, company_id as "companyId", name, email, phone, job_title as "jobTitle", notes, custom, archived_at as "archivedAt", version, created_at as "createdAt", updated_at as "updatedAt" from public.contacts where workspace_id = $1 order by created_at, id`,
  contactMethods: `select id, contact_id as "contactId", kind, label, value, position from public.contact_methods where workspace_id = $1 order by contact_id, position, created_at`,
  deals: `select id, company_id as "companyId", contact_id as "contactId", owner_id as "ownerId", pipeline_id as "pipelineId", stage_id as "stageId", position, title, amount_minor::float8 as "amountMinor", currency, expected_close_on::text as "expectedCloseOn", close_reason as "closeReason", notes, custom, archived_at as "archivedAt", version, created_at as "createdAt", updated_at as "updatedAt" from public.deals where workspace_id = $1 order by created_at, id`,
  recordTags: `select tag_id as "tagId", subject_type as "subjectType", subject_id as "subjectId" from public.record_tags where workspace_id = $1`,
  tasks: `select id, title, assignee_id as "assigneeId", company_id as "companyId", contact_id as "contactId", deal_id as "dealId", due_on::text as "dueOn", to_char(due_time, 'HH24:MI') as "dueTime", completed_at as "completedAt", archived_at as "archivedAt", version, created_at as "createdAt", updated_at as "updatedAt" from public.tasks where workspace_id = $1 order by created_at, id`,
  notes: `select id, subject_type as "subjectType", subject_id as "subjectId", kind, body, pinned, edited_at as "editedAt", created_at as "createdAt" from public.notes where workspace_id = $1 order by created_at, id`,
  activities: `select subject_type as "subjectType", subject_id as "subjectId", kind, payload, occurred_at as "occurredAt" from public.activities where workspace_id = $1 order by seq`,
  views: `select name, entity, owner_id is null as shared, config, is_default as "isDefault", position from public.views where workspace_id = $1 and archived_at is null and owner_id is null order by entity, position, id`,
} as const;

type Row = Record<string, unknown>;
const notFit = () =>
  new ApiError(
    400,
    "VALIDATION",
    "Some of the data in this file does not fit CoreCRM's rules, so nothing was loaded.",
  );

// The file is untrusted: check what the database cannot (options, values, views) before writing.
function assertFileFits(tables: Tables) {
  const defs = new Map<string, FieldDef>();
  const active: Record<string, number> = {};
  const pinned: Record<string, number> = {};
  try {
    for (const row of tables.customFields) {
      const options = normaliseOptions(
        row.type as FieldDef["type"],
        optionsSchema.parse(row.options ?? {}),
      );
      const def = { ...row, options } as unknown as FieldDef;
      defs.set(`${def.entity}:${def.key}`, def);
      if (!row.archivedAt) {
        const entity = String(row.entity);
        active[entity] = (active[entity] ?? 0) + 1;
        if (row.pinned) pinned[entity] = (pinned[entity] ?? 0) + 1;
      }
    }
    if (Object.values(active).some((n) => n > 60)) throw notFit();
    if (Object.values(pinned).some((n) => n > 2)) throw notFit();
    const records = [
      ["company", tables.companies],
      ["contact", tables.contacts],
      ["deal", tables.deals],
    ] as const;
    for (const [entity, rows] of records)
      for (const row of rows) {
        const values = (row.custom ?? {}) as CustomValues;
        for (const key of Object.keys(values)) {
          const def = defs.get(`${entity}:${key}`);
          if (!def) throw notFit();
          // People are replaced by the importer afterwards.
          if (def.type !== "user")
            normaliseValue(def, values[key], { memberIds: new Set() });
        }
      }
    for (const row of tables.activities) {
      const noteId = ((row.payload ?? {}) as Row).noteId;
      if (noteId !== undefined && !z.uuid().safeParse(noteId).success)
        throw notFit();
    }
    for (const row of tables.views) configSchema.parse(row.config);
  } catch (error) {
    if (error instanceof ApiError && error.message.startsWith("Some of"))
      throw error;
    throw notFit();
  }
}

type Tables = { -readonly [K in keyof typeof exportQueries]: Row[] };

const fileSchema = z.object({
  format: z.literal(format),
  version: z.literal(formatVersion),
  workspace: z.object({
    defaultCurrency: z.string().regex(/^[A-Z]{3}$/),
    timeZone: z.string().max(64),
    closeReasons: z.array(z.string()).max(20),
  }),
  tables: z.object(
    Object.fromEntries(
      Object.keys(exportQueries).map((name) => [
        name,
        z.array(z.record(z.string(), z.unknown())).max(500_000),
      ]),
    ) as Record<
      keyof typeof exportQueries,
      z.ZodArray<z.ZodRecord<z.ZodString, z.ZodUnknown>>
    >,
  ),
});

async function readTables(client: PoolClient, workspaceId: string) {
  const tables = {} as Tables;
  for (const [name, sql] of Object.entries(exportQueries))
    tables[name as keyof Tables] = (
      await client.query<Row>(sql, [workspaceId])
    ).rows;
  return tables;
}

// Inserts rows from a JSON array in one statement. `columns` pairs a column with its SQL type.
async function load(
  client: PoolClient,
  table: string,
  columns: [string, string][],
  rows: Row[],
  fixed: Record<string, unknown> = {},
) {
  if (!rows.length) return;
  const names = [...Object.keys(fixed), ...columns.map(([name]) => name)];
  const fixedParams = Object.values(fixed);
  const defs = columns.map(([name, type]) => `"${name}" ${type}`).join(", ");
  await client.query(
    `insert into public.${table} (${names.map((n) => `"${n}"`).join(", ")})
     select ${fixedParams
       .map((_, i) => `$${i + 2}`)
       .concat(columns.map(([name]) => `r."${name}"`))
       .join(", ")}
     from jsonb_to_recordset($1::jsonb) as r(${defs})`,
    [JSON.stringify(rows), ...fixedParams],
  );
}

export function registerWorkspaceTransferRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const base = "/api/workspaces/:workspaceId";
  type P = { Params: { workspaceId: string } };

  app.get<P>(`${base}/export/workspace`, async (request, reply) => {
    const body = await access(
      request,
      request.params.workspaceId,
      async (client, member) => {
        requireAdmin(member);
        const workspace = (
          await client.query<{
            name: string;
            default_currency: string;
            time_zone: string;
            close_reasons: string[];
          }>(
            "select name, default_currency, time_zone, close_reasons from public.workspaces where id = $1",
            [request.params.workspaceId],
          )
        ).rows[0]!;
        await recordAudit(
          client,
          request.params.workspaceId,
          member.userId,
          "workspace.exported",
        );
        return JSON.stringify({
          format,
          version: formatVersion,
          exportedAt: new Date().toISOString(),
          workspace: {
            name: workspace.name,
            defaultCurrency: workspace.default_currency,
            timeZone: workspace.time_zone,
            closeReasons: workspace.close_reasons,
          },
          tables: await readTables(client, request.params.workspaceId),
        });
      },
    );
    return reply
      .header("content-type", "application/json; charset=utf-8")
      .header(
        "content-disposition",
        'attachment; filename="corecrm-workspace.json"',
      )
      .header("cache-control", "no-store")
      .send(body);
  });

  app.post<P>(
    `${base}/import/workspace`,
    { bodyLimit: importBodyLimit },
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        requireAdmin(member);
        const workspaceId = request.params.workspaceId;
        await recordAudit(
          client,
          workspaceId,
          member.userId,
          "workspace.imported",
        );
        const parsed = fileSchema.safeParse(request.body);
        if (!parsed.success)
          throw new ApiError(
            400,
            "VALIDATION",
            "This is not a CoreCRM workspace export, or it is from a newer version.",
          );
        const { tables, workspace } = parsed.data as {
          tables: Tables;
          workspace: z.infer<typeof fileSchema>["workspace"];
        };
        const filled = await client.query<{ name: string }>(
          `select 'companies' as name where exists (select 1 from public.companies where workspace_id = $1)
         union all select 'contacts' where exists (select 1 from public.contacts where workspace_id = $1)
         union all select 'deals' where exists (select 1 from public.deals where workspace_id = $1)
         union all select 'tasks' where exists (select 1 from public.tasks where workspace_id = $1)
         union all select 'custom fields' where exists (select 1 from public.custom_fields where workspace_id = $1)
         union all select 'tags' where exists (select 1 from public.tags where workspace_id = $1)`,
          [workspaceId],
        );
        if (filled.rowCount)
          throw new ApiError(
            409,
            "CONFLICT",
            `A file can only be loaded into an empty workspace, and this one already has ${filled.rows.map((r) => r.name).join(", ")}.`,
          );
        assertFileFits(tables);
        const me = member.userId;
        const ids = new Map<string, string>();
        const fresh = (old: unknown) => {
          const key = String(old);
          if (!ids.has(key)) ids.set(key, randomUUID());
          return ids.get(key)!;
        };
        // Saved views mention records by id (stages, tags, pipelines); point them at the new ones.
        const remapIds = (value: unknown): unknown =>
          typeof value === "string"
            ? (ids.get(value) ?? value)
            : Array.isArray(value)
              ? value.map(remapIds)
              : value && typeof value === "object"
                ? Object.fromEntries(
                    Object.entries(value).map(([k, v]) => [k, remapIds(v)]),
                  )
                : value;
        const mapId = (old: unknown) =>
          old === null || old === undefined ? null : fresh(old);
        const owner = (old: unknown) =>
          old === null || old === undefined ? null : me;
        const userKeys = (entity: string) =>
          tables.customFields
            .filter((f) => f.entity === entity && f.type === "user")
            .map((f) => String(f.key));
        const remapCustom = (entity: string, custom: unknown) => {
          const value = { ...((custom as Row) ?? {}) };
          for (const key of userKeys(entity)) if (key in value) value[key] = me;
          return value;
        };
        const count: Record<string, number> = {};
        const run = async (
          table: string,
          columns: [string, string][],
          rows: Row[],
          fixed: Record<string, unknown> = {},
        ) => {
          count[table] = rows.length;
          await load(client, table, columns, rows, {
            workspace_id: workspaceId,
            ...fixed,
          });
        };
        try {
          // The workspace's own starter pipelines make way for the imported ones.
          await client.query(
            "update public.pipelines set archived_at = statement_timestamp() where workspace_id = $1 and archived_at is null",
            [workspaceId],
          );
          await client.query(
            "update public.workspaces set default_currency = $2, close_reasons = $3 where id = $1",
            [workspaceId, workspace.defaultCurrency, workspace.closeReasons],
          );
          const zone = await client.query(
            "select 1 from pg_catalog.pg_timezone_names where name = $1",
            [workspace.timeZone],
          );
          if (zone.rowCount)
            await client.query(
              "update public.workspaces set time_zone = $2 where id = $1",
              [workspaceId, workspace.timeZone],
            );
          const position = (rows: Row[]) => rows;
          await run(
            "pipelines",
            [
              ["id", "uuid"],
              ["name", "text"],
              ["position", "int"],
              ["archived_at", "timestamptz"],
            ],
            position(
              tables.pipelines.map((r) => ({
                id: fresh(r.id),
                name: r.name,
                position: Number(r.position) + 1000,
                archived_at: r.archivedAt,
              })),
            ),
          );
          await run(
            "pipeline_stages",
            [
              ["id", "uuid"],
              ["pipeline_id", "uuid"],
              ["name", "text"],
              ["kind", "text"],
              ["position", "int"],
            ],
            tables.stages.map((r) => ({
              id: fresh(r.id),
              pipeline_id: fresh(r.pipelineId),
              name: r.name,
              kind: r.kind,
              position: r.position,
            })),
          );
          await run(
            "custom_fields",
            [
              ["id", "uuid"],
              ["entity", "text"],
              ["key", "text"],
              ["label", "text"],
              ["type", "text"],
              ["options", "jsonb"],
              ["required", "boolean"],
              ["default_value", "jsonb"],
              ["help", "text"],
              ["position", "int"],
              ["pinned", "boolean"],
              ["archived_at", "timestamptz"],
            ],
            tables.customFields.map((r) => ({
              id: fresh(r.id),
              entity: r.entity,
              key: r.key,
              label: r.label,
              type: r.type,
              options: r.options,
              required: r.required,
              default_value: r.defaultValue,
              help: r.help,
              position: r.position,
              pinned: r.pinned,
              archived_at: r.archivedAt,
            })),
          );
          await run(
            "tags",
            [
              ["id", "uuid"],
              ["name", "text"],
              ["color", "text"],
            ],
            tables.tags.map((r) => ({
              id: fresh(r.id),
              name: r.name,
              color: r.color,
            })),
          );
          await run(
            "companies",
            [
              ["id", "uuid"],
              ["name", "text"],
              ["domain", "text"],
              ["industry", "text"],
              ["notes", "text"],
              ["custom", "jsonb"],
              ["archived_at", "timestamptz"],
              ["created_at", "timestamptz"],
              ["updated_at", "timestamptz"],
            ],
            tables.companies.map((r) => ({
              id: fresh(r.id),
              name: r.name,
              domain: r.domain,
              industry: r.industry,
              notes: r.notes,
              custom: remapCustom("company", r.custom),
              archived_at: r.archivedAt,
              created_at: r.createdAt,
              updated_at: r.updatedAt,
            })),
          );
          await run(
            "contacts",
            [
              ["id", "uuid"],
              ["company_id", "uuid"],
              ["name", "text"],
              ["email", "text"],
              ["phone", "text"],
              ["job_title", "text"],
              ["notes", "text"],
              ["custom", "jsonb"],
              ["archived_at", "timestamptz"],
              ["created_at", "timestamptz"],
              ["updated_at", "timestamptz"],
            ],
            tables.contacts.map((r) => ({
              id: fresh(r.id),
              company_id: mapId(r.companyId),
              name: r.name,
              email: r.email,
              phone: r.phone,
              job_title: r.jobTitle,
              notes: r.notes,
              custom: remapCustom("contact", r.custom),
              archived_at: r.archivedAt,
              created_at: r.createdAt,
              updated_at: r.updatedAt,
            })),
          );
          await run(
            "contact_methods",
            [
              ["contact_id", "uuid"],
              ["kind", "text"],
              ["label", "text"],
              ["value", "text"],
              ["value_normalized", "text"],
              ["position", "int"],
            ],
            tables.contactMethods.map((r) => ({
              contact_id: fresh(r.contactId),
              kind: r.kind,
              label: r.label,
              value: r.value,
              value_normalized:
                r.kind === "email"
                  ? String(r.value).trim().toLowerCase()
                  : String(r.value).replace(/[^\d+]/g, ""),
              position: r.position,
            })),
          );
          await run(
            "deals",
            [
              ["id", "uuid"],
              ["company_id", "uuid"],
              ["contact_id", "uuid"],
              ["owner_id", "text"],
              ["pipeline_id", "uuid"],
              ["stage_id", "uuid"],
              ["position", "int"],
              ["title", "text"],
              ["amount_minor", "bigint"],
              ["currency", "text"],
              ["expected_close_on", "date"],
              ["close_reason", "text"],
              ["notes", "text"],
              ["custom", "jsonb"],
              ["archived_at", "timestamptz"],
              ["created_at", "timestamptz"],
              ["updated_at", "timestamptz"],
            ],
            tables.deals.map((r) => ({
              id: fresh(r.id),
              company_id: mapId(r.companyId),
              contact_id: mapId(r.contactId),
              owner_id: owner(r.ownerId),
              pipeline_id: fresh(r.pipelineId),
              stage_id: fresh(r.stageId),
              position: r.position,
              title: r.title,
              amount_minor: r.amountMinor,
              currency: r.currency,
              expected_close_on: r.expectedCloseOn,
              close_reason: r.closeReason,
              notes: r.notes,
              custom: remapCustom("deal", r.custom),
              archived_at: r.archivedAt,
              created_at: r.createdAt,
              updated_at: r.updatedAt,
            })),
          );
          await run(
            "record_tags",
            [
              ["tag_id", "uuid"],
              ["subject_type", "text"],
              ["subject_id", "uuid"],
            ],
            tables.recordTags.map((r) => ({
              tag_id: fresh(r.tagId),
              subject_type: r.subjectType,
              subject_id: fresh(r.subjectId),
            })),
          );
          await run(
            "tasks",
            [
              ["id", "uuid"],
              ["title", "text"],
              ["assignee_id", "text"],
              ["company_id", "uuid"],
              ["contact_id", "uuid"],
              ["deal_id", "uuid"],
              ["due_on", "date"],
              ["due_time", "time"],
              ["completed_at", "timestamptz"],
              ["completed_by", "text"],
              ["archived_at", "timestamptz"],
              ["created_by", "text"],
              ["created_at", "timestamptz"],
              ["updated_at", "timestamptz"],
            ],
            tables.tasks.map((r) => ({
              id: fresh(r.id),
              title: r.title,
              assignee_id: owner(r.assigneeId),
              company_id: mapId(r.companyId),
              contact_id: mapId(r.contactId),
              deal_id: mapId(r.dealId),
              due_on: r.dueOn,
              due_time: r.dueTime,
              completed_at: r.completedAt,
              completed_by: r.completedAt ? me : null,
              archived_at: r.archivedAt,
              created_by: me,
              created_at: r.createdAt,
              updated_at: r.updatedAt,
            })),
          );
          await run(
            "notes",
            [
              ["id", "uuid"],
              ["subject_type", "text"],
              ["subject_id", "uuid"],
              ["kind", "text"],
              ["body", "text"],
              ["pinned", "boolean"],
              ["author_id", "text"],
              ["edited_at", "timestamptz"],
              ["created_at", "timestamptz"],
            ],
            tables.notes.map((r) => ({
              id: fresh(r.id),
              subject_type: r.subjectType,
              subject_id: fresh(r.subjectId),
              kind: r.kind,
              body: r.body,
              pinned: r.pinned,
              author_id: me,
              edited_at: r.editedAt,
              created_at: r.createdAt,
            })),
          );
          await run(
            "activities",
            [
              ["actor_id", "text"],
              ["subject_type", "text"],
              ["subject_id", "uuid"],
              ["kind", "text"],
              ["payload", "jsonb"],
              ["occurred_at", "timestamptz"],
            ],
            tables.activities.map((r) => {
              const payload = { ...((r.payload as Row) ?? {}) };
              if (typeof payload.noteId === "string")
                payload.noteId = fresh(payload.noteId);
              return {
                actor_id: me,
                subject_type: r.subjectType,
                subject_id: fresh(r.subjectId),
                kind: r.kind,
                payload,
                occurred_at: r.occurredAt,
              };
            }),
          );
          await run(
            "views",
            [
              ["name", "text"],
              ["entity", "text"],
              ["owner_id", "text"],
              ["config", "jsonb"],
              ["is_default", "boolean"],
              ["position", "int"],
              ["created_by", "text"],
            ],
            tables.views.map((r) => ({
              name: r.name,
              entity: r.entity,
              owner_id: null,
              config: remapIds(r.config),
              is_default: r.isDefault,
              position: r.position,
              created_by: me,
            })),
          );
        } catch (error) {
          const code = (error as { code?: string }).code ?? "";
          if (/^(22|23)/.test(code))
            throw new ApiError(
              400,
              "VALIDATION",
              "Some of the data in this file does not fit CoreCRM's rules, so nothing was loaded.",
            );
          throw error;
        }
        return { imported: count };
      }),
  );
}
