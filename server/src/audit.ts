import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { requireAdmin, type WorkspaceAccess } from "./roles.js";

const keepAuditDays = 400;

/**
 * Notes an action in the audit log, in the transaction that does it. A request made with an API key
 * says which one (set by the key's access check; empty otherwise).
 */
export async function recordAudit(
  client: Pick<PoolClient, "query">,
  workspaceId: string,
  actorId: string | null,
  kind: string,
  subject: string | null = null,
  detail: Record<string, unknown> = {},
) {
  await client.query(
    `insert into public.audit_events (workspace_id, actor_id, api_key_id, kind, subject, detail)
     values ($1, $2, nullif(current_setting('corecrm.api_key_id', true), '')::uuid, $3, $4, $5)`,
    [
      workspaceId,
      actorId,
      kind,
      subject?.slice(0, 200) ?? null,
      JSON.stringify(detail),
    ],
  );
}

export const cleanOldAudit = (pool: Pool) =>
  pool.query(
    "delete from public.audit_events where occurred_at < statement_timestamp() - $1 * interval '1 day'",
    [keepAuditDays],
  );

const querySchema = z.strictObject({
  kind: z
    .string()
    .regex(/^[a-z][a-z0-9_.]{0,39}$/)
    .optional(),
  who: z.string().max(100).optional(),
  after: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(5000).default(50),
  format: z.enum(["json", "csv"]).default("json"),
});

// Spreadsheet programs run cells that start with these characters as formulas.
const csvCell = (value: unknown) => {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
};

/** Reading the audit log. Owners and admins, signed in; keys cannot read it. */
export function registerAuditRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  app.get<{ Params: { workspaceId: string }; Querystring: unknown }>(
    "/api/workspaces/:workspaceId/audit-events",
    async (request, reply) => {
      const result = await access(
        request,
        request.params.workspaceId,
        async (client, member) => {
          requireAdmin(member);
          const input = querySchema.parse(request.query);
          if (input.format === "csv")
            await recordAudit(
              client,
              request.params.workspaceId,
              member.userId,
              "audit.exported",
              null,
              {
                kind: input.kind ?? null,
              },
            );
          const rows = await client.query<{ seq: string }>(
            `select e.seq::float8 as seq, e.id, e.actor_id as "actorId", u.name as "actorName", e.api_key_id as "apiKeyId",
             k.name as "apiKeyName", e.kind, coalesce(su.name, e.subject) as subject, e.detail, e.occurred_at as "occurredAt"
           from public.audit_events e
           left join public.auth_users u on u.id = e.actor_id
           left join public.api_keys k on k.id = e.api_key_id
           left join public.auth_users su on su.id = e.subject
           where e.workspace_id = $1 and ($2::text is null or e.kind = $2 or e.kind like $2 || '.%')
             and ($3::text is null or e.actor_id = $3) and ($4::bigint is null or e.seq < $4)
           order by e.seq desc limit $5`,
            [
              request.params.workspaceId,
              input.kind ?? null,
              input.who ?? null,
              input.after ?? null,
              input.limit + 1,
            ],
          );
          const more = rows.rows.length > input.limit;
          const items = rows.rows.slice(0, input.limit);
          return { input, items, nextCursor: more ? items.at(-1)!.seq : null };
        },
      );
      if (result.input.format === "csv") {
        const header = [
          "When",
          "Who",
          "API key",
          "Event",
          "Subject",
          "Details",
        ];
        const lines = (result.items as Record<string, unknown>[]).map((e) =>
          [
            e.occurredAt instanceof Date
              ? e.occurredAt.toISOString()
              : e.occurredAt,
            e.actorName ?? e.actorId,
            e.apiKeyName,
            e.kind,
            e.subject,
            JSON.stringify(e.detail),
          ]
            .map(csvCell)
            .join(","),
        );
        return reply
          .header("content-type", "text/csv; charset=utf-8")
          .header(
            "content-disposition",
            'attachment; filename="corecrm-audit-log.csv"',
          )
          .header("cache-control", "no-store")
          .send(
            `﻿${[header.map(csvCell).join(","), ...lines].join("\r\n")}\r\n`,
          );
      }
      return { items: result.items, nextCursor: result.nextCursor };
    },
  );
}
