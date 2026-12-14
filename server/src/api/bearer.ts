import type { FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { throttle } from "../database-guards.js";
import { ApiError } from "../http-errors.js";
import type { WorkspaceMember, WorkspaceRole } from "../roles.js";
import { hashKey, looksLikeKey } from "./keys.js";
import { findPublicRoute } from "./registry.js";

// Requests under /api/v1 are rewritten to the route behind them; this remembers which ones came that way.
const viaV1 = new WeakSet<object>();
export const rewriteV1 = (request: { url?: string }) => {
  const url = request.url ?? "";
  if (!url.startsWith("/api/v1/")) return url;
  viaV1.add(request);
  return `/api/${url.slice("/api/v1/".length)}`;
};
export const isV1Request = (request: FastifyRequest) => viaV1.has(request.raw);

export const bearerOf = (request: FastifyRequest) =>
  /^Bearer\s+(\S+)\s*$/i.exec(request.headers.authorization ?? "")?.[1];

const rank: Record<WorkspaceRole, number> = { member: 0, admin: 1, owner: 2 };
const weakest = (a: WorkspaceRole, b: WorkspaceRole) =>
  rank[a] <= rank[b] ? a : b;

type KeyRow = {
  id: string;
  workspace_id: string;
  scopes: string[];
  role_ceiling: "admin" | "member";
  created_by: string;
  rate_limit_per_min: number;
  revoked: boolean;
  expired: boolean;
  role: WorkspaceRole | null;
};

const refused = (message: string, status = 401, code = "UNAUTHENTICATED") =>
  new ApiError(status, code, message);

/**
 * Runs `work` as the person who made an API key, limited by the key's scopes and role ceiling.
 * Every check is made again on every request, so revoking a key or removing its maker takes effect at once.
 */
export async function runWithKey<T>(
  pool: Pool,
  request: FastifyRequest,
  workspaceId: string,
  work: (client: PoolClient, member: WorkspaceMember) => Promise<T>,
): Promise<T> {
  if (!isV1Request(request))
    throw refused("API keys work on /api/v1 routes, not on this address.");
  const route = findPublicRoute(request.method, request.routeOptions.url ?? "");
  if (!route)
    throw refused(
      "This route is not part of the public API.",
      404,
      "NOT_FOUND",
    );
  const key = bearerOf(request) ?? "";
  if (!looksLikeKey(key)) throw refused("This API key is not valid.");
  if (!z.uuid().safeParse(workspaceId).success)
    throw refused("Workspace not found.", 404, "NOT_FOUND");

  const found = await pool.query<KeyRow>(
    `select k.id, k.workspace_id, k.scopes, k.role_ceiling, k.created_by, k.rate_limit_per_min,
            k.revoked_at is not null as revoked,
            (k.expires_at is not null and k.expires_at <= statement_timestamp()) as expired,
            (select m.role from public.workspace_members m where m.workspace_id = k.workspace_id and m.user_id = k.created_by) as role
     from public.api_keys k where k.key_hash = $1`,
    [hashKey(key)],
  );
  const row = found.rows[0];
  if (!row) throw refused("This API key is not valid.");
  if (row.revoked) throw refused("This API key was revoked.");
  if (row.expired) throw refused("This API key has expired.");
  if (row.workspace_id !== workspaceId)
    throw refused("Workspace not found.", 404, "NOT_FOUND");
  if (!row.role)
    throw refused(
      "The person who made this key no longer has access to this workspace.",
    );
  if (!row.scopes.includes(route.scope))
    throw refused(`This key does not allow ${route.scope}.`, 403, "FORBIDDEN");

  try {
    await throttle(pool, `key:${row.id}`, 60_000, row.rate_limit_per_min);
  } catch (error) {
    if (error instanceof ApiError && error.statusCode === 429)
      throw new ApiError(
        429,
        "RATE_LIMITED",
        `This key is limited to ${row.rate_limit_per_min} requests a minute.`,
        { "retry-after": "60" },
      );
    throw error;
  }

  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('corecrm.api_key_id', $1, true)", [
      row.id,
    ]);
    await client.query(
      `update public.api_keys set last_used_at = statement_timestamp()
       where id = $1 and (last_used_at is null or last_used_at < statement_timestamp() - interval '1 minute')`,
      [row.id],
    );
    const result = await work(client, {
      userId: row.created_by,
      role: weakest(row.role, row.role_ceiling),
      apiKeyId: row.id,
    });
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
