import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { recordAudit } from "../audit.js";
import { ApiError } from "../http-errors.js";
import type { WorkspaceAccess, WorkspaceMember } from "../roles.js";
import {
  applyChange,
  bodyIsAcceptable,
  readCurrent,
  type StoredChange,
} from "./bearer.js";
import { publicRoutes } from "./registry.js";

// Changes that an approval-mode key asked for. A person looks at what would change, then approves it (it is made
// through the same route, as the key), edits it first, or rejects it. Admins decide on any; everyone else on their own keys.

type Row = StoredChange & {
  id: string;
  status: "pending" | "applied" | "failed" | "rejected";
  created_at: Date;
  decided_at: Date | null;
  reject_reason: string | null;
  result_status: number | null;
  error: string | null;
  key_name: string;
  created_by: string;
  decided_by_name: string | null;
};

const selectRow = `s.id, s.api_key_id, s.workspace_id, s.route_id, s.method, s.params, s.body, s.status, s.created_at,
  s.decided_at, s.reject_reason, s.result_status, s.error, k.name as key_name, k.created_by, u.name as decided_by_name`;
const fromRow = `public.suggested_changes s join public.api_keys k on k.id = s.api_key_id
  left join public.auth_users u on u.id = s.decided_by`;

const uuidLike =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idsIn = (value: unknown, found = new Set<string>()): Set<string> => {
  if (typeof value === "string" && uuidLike.test(value)) found.add(value);
  else if (Array.isArray(value)) value.forEach((item) => idsIn(item, found));
  else if (value && typeof value === "object")
    Object.values(value).forEach((item) => idsIn(item, found));
  return found;
};

/** Names for the ids in a suggestion, so a person reads "Qualified" and "Acme" instead of codes. */
async function namesFor(
  client: PoolClient,
  workspaceId: string,
  ids: Set<string>,
) {
  if (!ids.size) return {};
  const list = [...ids];
  const names: Record<string, string> = {};
  for (const sql of [
    "select id, name from public.pipeline_stages where workspace_id = $1 and id = any($2::uuid[])",
    "select id, name from public.companies where workspace_id = $1 and id = any($2::uuid[])",
    "select id, name from public.contacts where workspace_id = $1 and id = any($2::uuid[])",
    "select id, title as name from public.deals where workspace_id = $1 and id = any($2::uuid[])",
    "select id, title as name from public.tasks where workspace_id = $1 and id = any($2::uuid[])",
    "select u.id::text as id, u.name from public.auth_users u join public.workspace_members m on m.user_id = u.id where m.workspace_id = $1 and u.id = any($2::text[])",
  ]) {
    const rows = await client.query<{ id: string; name: string }>(sql, [
      workspaceId,
      list,
    ]);
    for (const row of rows.rows) names[row.id] = row.name;
  }
  return names;
}

const canDecide = (member: WorkspaceMember, row: Pick<Row, "created_by">) =>
  member.role !== "member" || row.created_by === member.userId;

const routeOf = (id: string) => publicRoutes().find((route) => route.id === id);

export function registerSuggestionRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
  pool: Pool,
) {
  const base = "/api/workspaces/:workspaceId/suggested-changes";
  type P = { Params: { workspaceId: string; changeId: string } };
  const scope = (member: WorkspaceMember) =>
    member.role === "member" ? member.userId : null;

  const present = async (
    client: PoolClient,
    workspaceId: string,
    rows: Row[],
  ) => {
    const withCurrent = await Promise.all(
      rows.map(async (row) => ({
        row,
        current: row.status === "pending" ? await readCurrent(pool, row) : null,
      })),
    );
    const ids = new Set<string>();
    for (const { row, current } of withCurrent) {
      idsIn(row.body, ids);
      idsIn(row.params, ids);
      idsIn(current, ids);
    }
    const names = await namesFor(client, workspaceId, ids);
    return withCurrent.map(({ row, current }) => {
      const body = row.body ?? {};
      return {
        id: row.id,
        keyName: row.key_name,
        routeId: row.route_id,
        summary: routeOf(row.route_id)?.summary ?? row.route_id,
        method: row.method,
        params: row.params,
        body: row.body,
        // What the record holds now for the fields being changed, to show before and after.
        current: current
          ? Object.fromEntries(
              Object.keys(body).map((field) => [field, current[field] ?? null]),
            )
          : null,
        names,
        status: row.status,
        createdAt: row.created_at,
        decidedAt: row.decided_at,
        decidedByName: row.decided_by_name,
        rejectReason: row.reject_reason,
        error: row.error,
      };
    });
  };

  app.get<P & { Querystring: unknown }>(base, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const input = z
        .strictObject({
          status: z.enum(["pending", "decided"]).default("pending"),
          limit: z.coerce.number().int().min(1).max(50).default(50),
        })
        .parse(request.query);
      const rows = await client.query<Row>(
        `select ${selectRow} from ${fromRow}
         where s.workspace_id = $1 and (s.status = 'pending') = ($2 = 'pending')
           and ($3::text is null or k.created_by = $3)
         order by case when s.status = 'pending' then s.created_at end asc, s.decided_at desc nulls last
         limit $4`,
        [request.params.workspaceId, input.status, scope(member), input.limit],
      );
      return {
        items: await present(client, request.params.workspaceId, rows.rows),
      };
    }),
  );

  app.get<P>(`${base}/count`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const result = await client.query<{ n: number }>(
        `select count(*)::int as n from public.suggested_changes s join public.api_keys k on k.id = s.api_key_id
         where s.workspace_id = $1 and s.status = 'pending' and ($2::text is null or k.created_by = $2)`,
        [request.params.workspaceId, scope(member)],
      );
      return { pending: result.rows[0]!.n };
    }),
  );

  const pending = async (
    client: PoolClient,
    request: { params: P["Params"] },
    member: WorkspaceMember,
  ) => {
    const found = await client.query<Row>(
      `select ${selectRow} from ${fromRow} where s.workspace_id = $1 and s.id = $2 for update of s`,
      [request.params.workspaceId, z.uuid().parse(request.params.changeId)],
    );
    const row = found.rows[0];
    if (!row || !canDecide(member, row))
      throw new ApiError(404, "NOT_FOUND", "Suggestion not found.");
    if (row.status !== "pending")
      throw new ApiError(
        409,
        "CONFLICT",
        "Someone already decided on this suggestion.",
      );
    return row;
  };

  // Change what would be sent before approving it.
  app.patch<P>(`${base}/:changeId`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const row = await pending(client, request, member);
      const input = z
        .strictObject({ body: z.record(z.string(), z.unknown()) })
        .parse(request.body);
      const route = routeOf(row.route_id);
      if (!route?.body)
        throw new ApiError(
          400,
          "VALIDATION",
          "This suggestion has nothing to edit.",
        );
      if (!bodyIsAcceptable(route, input.body))
        throw new ApiError(
          400,
          "VALIDATION",
          "Check the fields and try again.",
        );
      await client.query(
        "update public.suggested_changes set body = $2, request_hash = $3 where id = $1",
        [
          row.id,
          JSON.stringify(input.body),
          createHash("sha256")
            .update(`edited:${row.id}:${JSON.stringify(input.body)}`)
            .digest(),
        ],
      );
      await recordAudit(
        client,
        row.workspace_id,
        member.userId,
        "suggestion.edited",
        row.key_name,
        { changeId: row.id, routeId: row.route_id },
      );
      const updated = await client.query<Row>(
        `select ${selectRow} from ${fromRow} where s.id = $1`,
        [row.id],
      );
      return (
        await present(client, request.params.workspaceId, updated.rows)
      )[0];
    }),
  );

  app.post<P>(`${base}/:changeId/approve`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const row = await pending(client, request, member);
      let status: number;
      let message: string | null = null;
      try {
        const result = await applyChange(pool, row);
        status = result.status;
        if (status >= 400) {
          try {
            message =
              (JSON.parse(result.body) as { message?: string }).message ?? null;
          } catch {
            message = null;
          }
        }
      } catch (failure) {
        status = failure instanceof ApiError ? failure.statusCode : 500;
        message =
          failure instanceof ApiError
            ? failure.message
            : "The change could not be made.";
      }
      const ok = status >= 200 && status < 300;
      await client.query(
        `update public.suggested_changes set status = $2, decided_by = $3, decided_at = statement_timestamp(),
           result_status = $4, error = $5 where id = $1`,
        [
          row.id,
          ok ? "applied" : "failed",
          member.userId,
          status,
          ok
            ? null
            : (message ?? `The change was refused (${status}).`).slice(0, 500),
        ],
      );
      await recordAudit(
        client,
        row.workspace_id,
        member.userId,
        ok ? "suggestion.approved" : "suggestion.failed",
        row.key_name,
        {
          changeId: row.id,
          keyId: row.api_key_id,
          routeId: row.route_id,
          resultStatus: status,
        },
      );
      const updated = await client.query<Row>(
        `select ${selectRow} from ${fromRow} where s.id = $1`,
        [row.id],
      );
      return (
        await present(client, request.params.workspaceId, updated.rows)
      )[0];
    }),
  );

  app.post<P>(`${base}/:changeId/reject`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const row = await pending(client, request, member);
      const input = z
        .strictObject({ reason: z.string().trim().max(300).optional() })
        .parse(request.body ?? {});
      await client.query(
        `update public.suggested_changes set status = 'rejected', decided_by = $2, decided_at = statement_timestamp(), reject_reason = $3
         where id = $1`,
        [row.id, member.userId, input.reason || null],
      );
      await recordAudit(
        client,
        row.workspace_id,
        member.userId,
        "suggestion.rejected",
        row.key_name,
        { changeId: row.id, routeId: row.route_id },
      );
      const updated = await client.query<Row>(
        `select ${selectRow} from ${fromRow} where s.id = $1`,
        [row.id],
      );
      return (
        await present(client, request.params.workspaceId, updated.rows)
      )[0];
    }),
  );
}
