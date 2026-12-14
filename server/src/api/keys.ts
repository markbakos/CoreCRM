import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { recordAudit } from "../audit.js";
import { ApiError } from "../http-errors.js";
import { requireAdmin, type WorkspaceAccess } from "../roles.js";
import { allScopes } from "./registry.js";

const alphabet =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const keyPattern = /^crm_live_[0-9A-Za-z]{43}$/;
const maxActiveKeys = 50;

/** A new key: 32 random bytes in base 62 behind a prefix that secret scanners recognise. */
export function generateKey() {
  let n = BigInt(`0x${randomBytes(32).toString("hex")}`);
  let body = "";
  while (n > 0n) {
    body = alphabet[Number(n % 62n)] + body;
    n /= 62n;
  }
  const key = `crm_live_${body.padStart(43, "0")}`;
  return { key, prefix: key.slice(0, 13), hash: hashKey(key) };
}

export const hashKey = (key: string) =>
  createHash("sha256").update(key).digest();
export const looksLikeKey = (value: string) => keyPattern.test(value);
export const sameHash = (a: Buffer, b: Buffer) =>
  a.length === b.length && timingSafeEqual(a, b);

const createSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  scopes: z
    .array(z.enum(allScopes as [string, ...string[]]))
    .min(1)
    .max(60),
  roleCeiling: z.enum(["admin", "member"]).default("member"),
  // null means the key never expires.
  expiresInDays: z.number().int().min(1).max(730).nullable().default(365),
  rateLimitPerMin: z.number().int().min(1).max(6000).default(120),
  // Changes the key asks for wait for a person to approve them.
  approvalMode: z.boolean().default(false),
});

const select = `k.id, k.name, k.prefix, k.scopes, k.role_ceiling as "roleCeiling", k.created_at as "createdAt",
  k.expires_at as "expiresAt", k.last_used_at as "lastUsedAt", k.revoked_at as "revokedAt",
  k.rate_limit_per_min as "rateLimitPerMin", k.approval_mode as "approvalMode", k.created_by as "createdBy", u.name as "createdByName"`;

/** Making, listing and revoking keys. Only signed-in owners and admins can; a key can never do it to itself. */
export function registerApiKeyRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const path = "/api/workspaces/:workspaceId/api-keys";
  type Params = { Params: { workspaceId: string; keyId: string } };

  app.get<Params>(path, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      requireAdmin(member);
      const result = await client.query(
        `select ${select} from public.api_keys k join public.auth_users u on u.id = k.created_by
         where k.workspace_id = $1 order by k.created_at desc, k.id`,
        [request.params.workspaceId],
      );
      return { items: result.rows };
    }),
  );

  app.post<Params>(path, async (request, reply) => {
    const created = await access(
      request,
      request.params.workspaceId,
      async (client, member) => {
        requireAdmin(member);
        const input = createSchema.parse(request.body);
        const active = await client.query<{ n: number }>(
          `select count(*)::int as n from public.api_keys where workspace_id = $1 and revoked_at is null
             and (expires_at is null or expires_at > statement_timestamp())`,
          [request.params.workspaceId],
        );
        if (active.rows[0]!.n >= maxActiveKeys)
          throw new ApiError(
            409,
            "LIMIT",
            `A workspace can have ${maxActiveKeys} active API keys. Revoke one you no longer use.`,
          );
        const { key, prefix, hash } = generateKey();
        const result = await client.query<{ id: string }>(
          `insert into public.api_keys (workspace_id, name, prefix, key_hash, scopes, role_ceiling, created_by, expires_at, rate_limit_per_min, approval_mode)
           values ($1, $2, $3, $4, $5, $6, $7, case when $8::int is null then null else statement_timestamp() + $8::int * interval '1 day' end, $9, $10)
           returning id`,
          [
            request.params.workspaceId,
            input.name,
            prefix,
            hash,
            [...new Set(input.scopes)],
            input.roleCeiling,
            member.userId,
            input.expiresInDays,
            input.rateLimitPerMin,
            input.approvalMode,
          ],
        );
        await recordAudit(
          client,
          request.params.workspaceId,
          member.userId,
          "key.created",
          input.name,
          {
            keyId: result.rows[0]!.id,
            scopes: [...new Set(input.scopes)],
            roleCeiling: input.roleCeiling,
            expiresInDays: input.expiresInDays,
            approvalMode: input.approvalMode,
          },
        );
        const row = await client.query(
          `select ${select} from public.api_keys k join public.auth_users u on u.id = k.created_by where k.id = $1`,
          [result.rows[0]!.id],
        );
        // The key itself is shown here once and never again.
        return { ...row.rows[0], key };
      },
    );
    return reply.code(201).send(created);
  });

  app.delete<Params>(`${path}/:keyId`, async (request, reply) => {
    await access(
      request,
      request.params.workspaceId,
      async (client, member) => {
        requireAdmin(member);
        const result = await client.query(
          `update public.api_keys set revoked_at = statement_timestamp()
           where workspace_id = $1 and id = $2 and revoked_at is null returning id, name`,
          [request.params.workspaceId, z.uuid().parse(request.params.keyId)],
        );
        if (!result.rowCount)
          throw new ApiError(404, "NOT_FOUND", "Key not found.");
        await recordAudit(
          client,
          request.params.workspaceId,
          member.userId,
          "key.revoked",
          result.rows[0].name,
          { keyId: result.rows[0].id },
        );
      },
    );
    return reply.code(204).send();
  });
}
