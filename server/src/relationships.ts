import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ApiError } from "./http-errors.js";
import type { WorkspaceAccess } from "./workspace-access.js";

const name = z.string().trim().min(1).max(100);
const archivedAt = z.iso.datetime({ offset: true }).nullable();
const companyFields = {
  name,
  domain: z
    .string()
    .trim()
    .max(253)
    .refine(
      (value) =>
        !value ||
        /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(value),
    ),
  industry: z.string().trim().max(100),
  notes: z.string().max(5000),
  archivedAt,
};
const contactFields = {
  name,
  email: z
    .string()
    .trim()
    .max(254)
    .refine((value) => !value || z.email().safeParse(value).success),
  phone: z.string().trim().max(50),
  jobTitle: z.string().trim().max(100),
  notes: z.string().max(5000),
  companyId: z.uuid().nullable(),
  archivedAt,
};
const pageSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  after: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
  archived: z.enum(["exclude", "include", "only"]).default("exclude"),
});
const recordIdSchema = z.uuid();

const resources = [
  {
    table: "companies",
    fields: companyFields,
    columns: ["name", "domain", "industry", "notes", "archived_at"],
    keys: ["name", "domain", "industry", "notes", "archivedAt"],
    select: `id, name, coalesce(domain, '') as domain, coalesce(industry, '') as industry,
      coalesce(notes, '') as notes, archived_at as "archivedAt", version`,
  },
  {
    table: "contacts",
    fields: contactFields,
    columns: [
      "name",
      "email",
      "phone",
      "job_title",
      "notes",
      "company_id",
      "archived_at",
    ],
    keys: [
      "name",
      "email",
      "phone",
      "jobTitle",
      "notes",
      "companyId",
      "archivedAt",
    ],
    select: `id, name, coalesce(email, '') as email, coalesce(phone, '') as phone,
      coalesce(job_title, '') as "jobTitle", coalesce(notes, '') as notes,
      company_id as "companyId", archived_at as "archivedAt", version`,
  },
] as const;

export function registerRelationshipRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  for (const resource of resources) {
    const path = `/api/workspaces/:workspaceId/${resource.table}`;
    const createSchema = z.strictObject({
      ...resource.fields,
      archivedAt: archivedAt.default(null),
    });
    const updateSchema = z.strictObject({
      ...resource.fields,
      expectedVersion: z.number().int().positive().max(2_147_483_647),
    });
    const table = `public.${resource.table}`;

    app.get<{ Params: { workspaceId: string } }>(path, async (request) =>
      access(request, request.params.workspaceId, async (client) => {
        const { limit, after, q, archived } = pageSchema.parse(request.query);
        const search = q ? `%${q.replace(/[\\%_]/g, "\\$&")}%` : null;
        const result = await client.query<{ id: string }>(
          `select ${resource.select} from ${table}
           where workspace_id = $1 and ($2::uuid is null or id > $2::uuid)
             and ($3::text is null or name ilike $3 escape E'\\\\')
             and ($4::text = 'include' or ($4 = 'exclude' and archived_at is null)
               or ($4 = 'only' and archived_at is not null))
           order by id asc limit $5`,
          [
            request.params.workspaceId,
            after ?? null,
            search,
            archived,
            limit + 1,
          ],
        );
        const items = result.rows.slice(0, limit);
        return {
          items,
          nextCursor: result.rows.length > limit ? items.at(-1)!.id : null,
        };
      }),
    );

    app.get<{ Params: { workspaceId: string; recordId: string } }>(
      `${path}/:recordId`,
      async (request) =>
        access(request, request.params.workspaceId, async (client) => {
          const recordId = recordIdSchema.parse(request.params.recordId);
          const result = await client.query(
            `select ${resource.select} from ${table} where workspace_id = $1 and id = $2`,
            [request.params.workspaceId, recordId],
          );
          if (!result.rowCount)
            throw new ApiError(404, "NOT_FOUND", "Record not found.");
          return result.rows[0];
        }),
    );

    app.post<{ Params: { workspaceId: string } }>(
      path,
      async (request, reply) => {
        const record = await access(
          request,
          request.params.workspaceId,
          async (client) => {
            const input = createSchema.parse(request.body);
            const values = resource.keys.map(
              (key) => input[key as keyof typeof input],
            );
            const placeholders = resource.columns.map(
              (_, index) => `$${index + 2}`,
            );
            const result = await client.query(
              `insert into ${table} (workspace_id, ${resource.columns.join(", ")})
           values ($1, ${placeholders.join(", ")})
           returning ${resource.select}`,
              [request.params.workspaceId, ...values],
            );
            return result.rows[0];
          },
        );
        return reply.code(201).send(record);
      },
    );

    app.patch<{ Params: { workspaceId: string; recordId: string } }>(
      `${path}/:recordId`,
      async (request) =>
        access(request, request.params.workspaceId, async (client) => {
          const recordId = recordIdSchema.parse(request.params.recordId);
          const input = updateSchema.parse(request.body);
          const values = resource.keys.map(
            (key) => input[key as keyof typeof input],
          );
          const assignments = resource.columns.map(
            (column, index) => `${column} = $${index + 4}`,
          );
          const result = await client.query(
            `update ${table} set ${assignments.join(", ")}
           where workspace_id = $1 and id = $2 and version = $3 returning ${resource.select}`,
            [
              request.params.workspaceId,
              recordId,
              input.expectedVersion,
              ...values,
            ],
          );
          if (result.rowCount) return result.rows[0];
          const existing = await client.query(
            `select 1 from ${table} where workspace_id = $1 and id = $2`,
            [request.params.workspaceId, recordId],
          );
          if (existing.rowCount)
            throw new ApiError(
              409,
              "CONFLICT",
              "Record has changed. Reload and try again.",
            );
          throw new ApiError(404, "NOT_FOUND", "Record not found.");
        }),
    );
  }
}
