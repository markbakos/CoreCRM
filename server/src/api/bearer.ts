import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { throttle } from "../database-guards.js";
import { recordAudit } from "../audit.js";
import { ApiError } from "../http-errors.js";
import type { WorkspaceMember, WorkspaceRole } from "../roles.js";
import { hashKey, looksLikeKey } from "./keys.js";
import {
  findPublicRoute,
  publicRoutes,
  scopesNeeded,
  type PublicRoute,
} from "./registry.js";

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

// A partial update reads the record first, through the route a client would use. That inner call has no key of
// its own: it carries a one-time token only this module knows, so it is neither counted nor judged a second time.
type Identity = {
  keyId: string;
  userId: string;
  role: WorkspaceRole;
  workspaceId: string;
};
/** `apply` marks a change a person approved: it goes through the route as the key, but is not judged or held again. */
type Trusted = Identity & { apply?: boolean };
const internal = new Map<string, Trusted>();
let injector: FastifyInstance["inject"] | undefined;
export const useInjector = (app: FastifyInstance) => {
  injector = app.inject.bind(app);
};
/** Requests answered from an earlier identical request (see Idempotency-Key). */
export const replayed = new WeakSet<object>();

const sha = (text: string) => createHash("sha256").update(text).digest();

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
  approval_mode: boolean;
  revoked: boolean;
  expired: boolean;
  role: WorkspaceRole | null;
};

const refused = (message: string, status = 401, code = "UNAUTHENTICATED") =>
  new ApiError(status, code, message);

/** The route as a path for this request's own parameters. */
function pathFor(route: PublicRoute, params: Record<string, unknown>) {
  return route.path.replace(/:(\w+)/g, (_, name: string) =>
    encodeURIComponent(String(params[name] ?? "")),
  );
}

/** A partial update: the record as it is now, with the caller's fields laid over it. */
async function mergedBody(
  route: PublicRoute,
  request: FastifyRequest,
  identity: Identity,
) {
  const body = request.body;
  if (typeof body !== "object" || body === null || Array.isArray(body))
    throw new ApiError(400, "VALIDATION", "Send a JSON object.");
  const reader = publicRoutes().find((r) => r.id === route.merge!.read);
  if (!reader || !injector) throw new Error("Partial updates are not set up.");
  const token = randomUUID();
  // The read is the server's own, even when the change it prepares was approved by a person.
  internal.set(token, { ...identity, apply: false });
  let read;
  try {
    read = await injector({
      method: "GET",
      url: pathFor(reader, request.params as Record<string, unknown>),
      headers: { authorization: `Bearer ${token}` },
    });
  } finally {
    internal.delete(token);
  }
  if (read.statusCode !== 200) {
    const error = read.json() as { error?: string; message?: string };
    throw new ApiError(
      read.statusCode,
      error.error ?? "NOT_FOUND",
      error.message ?? "Not found.",
    );
  }
  const current = read.json() as Record<string, unknown>;
  const { expectedVersion, ...changes } = body as Record<string, unknown>;
  const ifMatch = /^(?:W\/)?"?(\d{1,10})"?$/.exec(
    String(request.headers["if-match"] ?? ""),
  )?.[1];
  return {
    ...route.merge!.fromRecord(current),
    ...changes,
    // Without a version from the caller, the version just read: a change in between fails with 409 instead of
    // writing over it.
    expectedVersion:
      expectedVersion ?? (ifMatch ? Number(ifMatch) : current.version),
  };
}

const keyColumns = `k.id, k.workspace_id, k.scopes, k.role_ceiling, k.created_by, k.rate_limit_per_min, k.approval_mode,
            k.revoked_at is not null as revoked,
            (k.expires_at is not null and k.expires_at <= statement_timestamp()) as expired,
            (select m.role from public.workspace_members m where m.workspace_id = k.workspace_id and m.user_id = k.created_by) as role`;

function usable(row: KeyRow | undefined) {
  if (!row) throw refused("This API key is not valid.");
  if (row.revoked) throw refused("This API key was revoked.");
  if (row.expired) throw refused("This API key has expired.");
  if (!row.role)
    throw refused(
      "The person who made this key no longer has access to this workspace.",
    );
  return { ...row, role: row.role };
}

/** Finds a key and checks it is still usable: it exists, is not revoked or expired, and its maker still belongs to the workspace. */
export async function loadKey(pool: Pool, key: string) {
  if (!looksLikeKey(key)) throw refused("This API key is not valid.");
  const found = await pool.query<KeyRow>(
    `select ${keyColumns} from public.api_keys k where k.key_hash = $1`,
    [hashKey(key)],
  );
  return usable(found.rows[0]);
}

const identityOf = (row: ReturnType<typeof usable>): Identity => ({
  keyId: row.id,
  userId: row.created_by,
  role: weakest(row.role, row.role_ceiling),
  workspaceId: row.workspace_id,
});

/** A change waiting for a person, as the approval routes need it. */
export type StoredChange = {
  api_key_id: string;
  workspace_id: string;
  route_id: string;
  method: string;
  params: Record<string, string>;
  body: Record<string, unknown> | null;
};

const urlOf = (route: PublicRoute, params: Record<string, string>) =>
  `/api/v1${pathFor(route, params).replace(/^\/api/, "")}`;

/**
 * Carries out an approved change through its route, as the key that asked for it. The key's access is checked again
 * now: a key that was revoked, expired or narrowed since cannot be used to do it.
 */
export async function applyChange(pool: Pool, change: StoredChange) {
  const found = await pool.query<KeyRow>(
    `select ${keyColumns} from public.api_keys k where k.id = $1`,
    [change.api_key_id],
  );
  const row = usable(found.rows[0]);
  const route = publicRoutes().find(
    (candidate) => candidate.id === change.route_id,
  );
  if (!route || !injector) throw new Error("This change cannot be applied.");
  for (const needed of scopesNeeded(route, change.params))
    if (!row.scopes.includes(needed))
      throw refused(`The key no longer allows ${needed}.`, 403, "FORBIDDEN");
  const token = randomUUID();
  internal.set(token, { ...identityOf(row), apply: true });
  try {
    const response = await injector({
      method: route.method,
      url: urlOf(route, change.params),
      headers: { authorization: `Bearer ${token}` },
      ...(change.body ? { payload: change.body } : {}),
    });
    return { status: response.statusCode, body: response.body };
  } finally {
    internal.delete(token);
  }
}

/** The current record behind an update, read as the key, for showing what a suggestion would change. */
export async function readCurrent(pool: Pool, change: StoredChange) {
  const route = publicRoutes().find(
    (candidate) => candidate.id === change.route_id,
  );
  const reader =
    route?.merge && publicRoutes().find((r) => r.id === route.merge!.read);
  if (!reader || !injector) return null;
  const found = await pool.query<KeyRow>(
    `select ${keyColumns} from public.api_keys k where k.id = $1`,
    [change.api_key_id],
  );
  const row = found.rows[0];
  if (!row?.role) return null;
  const token = randomUUID();
  internal.set(token, identityOf({ ...row, role: row.role }));
  try {
    const response = await injector({
      method: "GET",
      url: urlOf(reader, change.params),
      headers: { authorization: `Bearer ${token}` },
    });
    return response.statusCode === 200
      ? (response.json() as Record<string, unknown>)
      : null;
  } finally {
    internal.delete(token);
  }
}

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
  const key = bearerOf(request) ?? "";
  const trusted = internal.get(key);
  if (trusted && trusted.workspaceId !== workspaceId)
    throw refused("Workspace not found.", 404, "NOT_FOUND");
  // A request the server makes for itself (reading a record before an update) needs nothing more.
  if (trusted && !trusted.apply)
    return inTransaction(pool, trusted, request, undefined, work);
  if (!isV1Request(request))
    throw refused("API keys work on /api/v1 routes, not on this address.");
  const route = findPublicRoute(request.method, request.routeOptions.url ?? "");
  if (!route)
    throw refused(
      "This route is not part of the public API.",
      404,
      "NOT_FOUND",
    );
  if (!z.uuid().safeParse(workspaceId).success)
    throw refused("Workspace not found.", 404, "NOT_FOUND");

  let identity: Identity;
  let idempotencyKey: string | undefined = key;
  if (trusted) {
    // An approved change: already judged when it was suggested and again when it was approved.
    identity = trusted;
    idempotencyKey = undefined;
  } else {
    const row = await loadKey(pool, key);
    if (row.workspace_id !== workspaceId)
      throw refused("Workspace not found.", 404, "NOT_FOUND");
    for (const needed of scopesNeeded(
      route,
      request.params as Record<string, string>,
    ))
      if (!row.scopes.includes(needed))
        throw refused(`This key does not allow ${needed}.`, 403, "FORBIDDEN");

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
    identity = identityOf(row);
    // A key that needs approval changes nothing itself: the change is kept for a person to look at.
    if (row.approval_mode && request.method !== "GET" && !route.safe)
      throw await holdForApproval(pool, route, request, identity);
  }
  // The caller's own request, before a partial update is completed, is what an Idempotency-Key vouches for.
  const requestHash = sha(
    `${request.method} ${request.url} ${JSON.stringify(request.body ?? null)}`,
  );
  if (route.merge && request.method === "PATCH")
    request.body = await mergedBody(route, request, identity);
  return inTransaction(
    pool,
    identity,
    request,
    request.method === "GET" || !idempotencyKey
      ? undefined
      : {
          key: idempotencyKey,
          requestHash,
          header: request.headers["idempotency-key"],
        },
    work,
  );
}

const maxPendingPerKey = 100;

/** A body the route would take. Fields it does not know are refused, as the routes themselves refuse them. */
export function bodyIsAcceptable(route: PublicRoute, body: unknown) {
  const schema = route.body;
  if (!schema) return body === null || body === undefined;
  if (!schema.safeParse(body).success) return false;
  if (schema instanceof z.ZodObject && typeof body === "object" && body)
    return Object.keys(body).every((field) => field in schema.shape);
  return true;
}
/** Answers a request from an approval-mode key: the change is stored, not made. */
export class ChangeHeld extends ApiError {
  constructor(public readonly payload: Record<string, unknown>) {
    super(202, "PENDING_APPROVAL", String(payload.message));
  }
}
/** Requests answered by holding the change; their body is not an answer in the route's own shape. */
export const held = new WeakSet<object>();

async function holdForApproval(
  pool: Pool,
  route: PublicRoute,
  request: FastifyRequest,
  identity: Identity,
) {
  let body: unknown = request.body ?? null;
  if (route.body) {
    if (!bodyIsAcceptable(route, body))
      return new ApiError(400, "VALIDATION", "Check the fields and try again.");
    body = request.body;
  }
  const params = { ...(request.params as Record<string, string>) };
  const hash = sha(
    `${route.id}\0${JSON.stringify(params)}\0${JSON.stringify(body)}`,
  );
  const made = await pool.query<{ id: string }>(
    `insert into public.suggested_changes (workspace_id, api_key_id, route_id, method, params, body, request_hash)
     select $1, $2, $3, $4, $5, $6, $7
     where (select count(*) from public.suggested_changes where api_key_id = $2 and status = 'pending') < $8
     on conflict (api_key_id, request_hash) where status = 'pending' do nothing
     returning id`,
    [
      identity.workspaceId,
      identity.keyId,
      route.id,
      route.method,
      JSON.stringify(params),
      body === null ? null : JSON.stringify(body),
      hash,
      maxPendingPerKey,
    ],
  );
  let id = made.rows[0]?.id;
  if (!id) {
    const same = await pool.query<{ id: string }>(
      "select id from public.suggested_changes where api_key_id = $1 and request_hash = $2 and status = 'pending'",
      [identity.keyId, hash],
    );
    id = same.rows[0]?.id;
  }
  if (!id)
    return new ApiError(
      409,
      "LIMIT",
      `This key already has ${maxPendingPerKey} changes waiting for approval. A person needs to decide on them first.`,
    );
  held.add(request.raw);
  return new ChangeHeld({
    suggestedChange: { id, status: "pending" },
    message:
      "This key needs a person's approval for changes. The change was saved as a suggestion and has not been made.",
  });
}

async function inTransaction<T>(
  pool: Pool,
  identity: Identity,
  request: FastifyRequest,
  idempotency:
    | {
        key: string;
        requestHash: Buffer;
        header: string | string[] | undefined;
      }
    | undefined,
  work: (client: PoolClient, member: WorkspaceMember) => Promise<T>,
): Promise<T> {
  let replayKey: Buffer | undefined;
  if (idempotency?.header !== undefined) {
    const value = idempotency.header;
    if (typeof value !== "string" || !/^[\x21-\x7e]{1,200}$/.test(value))
      throw new ApiError(
        400,
        "VALIDATION",
        "Idempotency-Key must be 1 to 200 printable characters.",
      );
    replayKey = sha(`${idempotency.key}\0${value}`);
  }
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('corecrm.api_key_id', $1, true)", [
      identity.keyId,
    ]);
    // Use is noted in the audit log about once an hour per key, not once per request.
    const touched = await client.query<{
      touched: number;
      before: Date | null;
    }>(
      `with old as (select last_used_at from public.api_keys where id = $1),
       upd as (update public.api_keys set last_used_at = statement_timestamp()
         where id = $1 and (last_used_at is null or last_used_at < statement_timestamp() - interval '1 minute') returning id)
       select (select count(*)::int from upd) as touched, (select last_used_at from old) as before`,
      [identity.keyId],
    );
    const { touched: wrote, before } = touched.rows[0]!;
    if (wrote && (!before || before.getTime() < Date.now() - 3_600_000))
      await recordAudit(
        client,
        identity.workspaceId,
        identity.userId,
        "key.used",
      );
    if (replayKey && idempotency) {
      // A second try of the same request waits here for the first to finish, then gets its answer.
      const reserved = await client.query(
        `insert into public.idempotency_keys (key_hash, workspace_id, request_hash) values ($1, $2, $3)
         on conflict do nothing returning key_hash`,
        [replayKey, identity.workspaceId, idempotency.requestHash],
      );
      if (!reserved.rowCount) {
        const earlier = (
          await client.query<{ request_hash: Buffer; response: T }>(
            "select request_hash, response from public.idempotency_keys where key_hash = $1",
            [replayKey],
          )
        ).rows[0];
        if (!earlier || !earlier.request_hash.equals(idempotency.requestHash))
          throw new ApiError(
            422,
            "IDEMPOTENCY_MISMATCH",
            "This Idempotency-Key was already used for a different request.",
          );
        await client.query("commit");
        replayed.add(request.raw);
        return earlier.response;
      }
    }
    const result = await work(client, {
      userId: identity.userId,
      role: identity.role,
      apiKeyId: identity.keyId,
    });
    if (replayKey)
      await client.query(
        "update public.idempotency_keys set response = $2 where key_hash = $1",
        [replayKey, JSON.stringify(result ?? null)],
      );
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
