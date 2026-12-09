import { createHash, randomBytes, randomUUID } from "node:crypto";
import { fromNodeHeaders } from "better-auth/node";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import type { Auth } from "./auth.js";
import { ApiError } from "./http-errors.js";
import { requireAdmin, type WorkspaceAccess } from "./workspace-access.js";

const inviteLifetimeMs = 7 * 24 * 60 * 60 * 1000;
const password = z.string().min(12).max(128);
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const inviteSchema = z.strictObject({
  email: z.email().trim().toLowerCase().max(254),
  role: z.enum(["admin", "member"]),
});

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

// The database functions signal rule violations with stable message codes.
const databaseErrors: Record<string, [number, string, string]> = {
  invitation_invalid: [
    404,
    "INVITATION_INVALID",
    "This invitation is no longer valid. Ask for a new one.",
  ],
  invitation_email_mismatch: [
    403,
    "INVITATION_EMAIL",
    "Sign in with the email address this invitation was sent to.",
  ],
  account_exists: [
    409,
    "ACCOUNT_EXISTS",
    "An account already exists for this email. Sign in to accept the invitation.",
  ],
  already_member: [409, "CONFLICT", "You already belong to this workspace."],
  forbidden: [
    403,
    "FORBIDDEN",
    "You do not have permission to make this change.",
  ],
  not_found: [404, "NOT_FOUND", "Member not found."],
  invalid_change: [400, "VALIDATION", "That change is not allowed."],
  invalid_reassign: [
    400,
    "VALIDATION",
    "Choose another workspace member to take over the deals.",
  ],
  owner_cannot_leave: [
    409,
    "CONFLICT",
    "The owner cannot be removed. Transfer ownership first.",
  ],
};

async function guarded<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    const known =
      typeof error === "object" && error !== null && "code" in error
        ? error.code === "P0001" && "message" in error
          ? databaseErrors[String(error.message)]
          : undefined
        : undefined;
    if (known) throw new ApiError(...known);
    throw error;
  }
}

async function throttle(
  pool: Pool,
  key: string,
  windowMs: number,
  max: number,
) {
  const now = Date.now();
  const result = await pool.query<{ count: number }>(
    `insert into public.auth_rate_limits (id, key, count, "lastRequest")
     values ($1, $2, 1, $3)
     on conflict (key) do update set
       count = case when public.auth_rate_limits."lastRequest" < $3 - $4 then 1
                    else public.auth_rate_limits.count + 1 end,
       "lastRequest" = $3
     returning count`,
    [randomUUID(), key, now, windowMs],
  );
  if ((result.rows[0]?.count ?? 0) > max)
    throw new ApiError(
      429,
      "RATE_LIMITED",
      "Too many attempts. Wait a minute before trying again.",
    );
}

export function registerInvitationRoutes(
  app: FastifyInstance,
  auth: Auth,
  pool: Pool,
) {
  const limit = (request: FastifyRequest, scope: string) =>
    throttle(pool, `invite:${scope}:${request.ip}`, 60_000, 20);

  // Lookup keeps the secret in the body, so it never appears in a URL or log.
  app.post("/api/invitations/lookup", async (request) => {
    await limit(request, "lookup");
    const { token } = z
      .strictObject({ token: tokenSchema })
      .parse(request.body);
    const result = await pool.query<{
      workspace: string;
      role: string;
      email: string;
      invitedBy: string;
      hasAccount: boolean;
    }>(
      `select w.name as workspace, i.role, i.email, u.name as "invitedBy",
              exists (select 1 from public.auth_users a where lower(a.email) = i.email) as "hasAccount"
       from public.workspace_invitations i
       join public.workspaces w on w.id = i.workspace_id
       join public.auth_users u on u.id = i.invited_by
       where i.token_hash = $1 and i.accepted_at is null and i.revoked_at is null
         and i.expires_at > statement_timestamp()`,
      [hashToken(token)],
    );
    const row = result.rows[0];
    if (!row)
      throw new ApiError(
        404,
        "INVITATION_INVALID",
        "This invitation is no longer valid. Ask for a new one.",
      );
    return row;
  });

  app.post("/api/invitations/accept", async (request, reply) => {
    await limit(request, "accept");
    const input = z
      .strictObject({
        token: tokenSchema,
        name: z.string().trim().min(1).max(100),
        password,
      })
      .parse(request.body);
    const passwordHash = await hashPassword(input.password);
    const workspaceId = await guarded(async () => {
      const result = await pool.query<{ id: string }>(
        "select public.accept_invitation($1, $2, $3, $4) as id",
        [hashToken(input.token), randomUUID(), input.name, passwordHash],
      );
      return result.rows[0]?.id;
    });
    return reply.code(201).send({ workspaceId });
  });

  app.post("/api/invitations/accept-signed-in", async (request, reply) => {
    await limit(request, "accept-signed-in");
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
    });
    if (!session)
      throw new ApiError(401, "UNAUTHENTICATED", "Sign in to continue.");
    const { token } = z
      .strictObject({ token: tokenSchema })
      .parse(request.body);
    const workspaceId = await guarded(async () => {
      const result = await pool.query<{ id: string }>(
        "select public.accept_invitation_existing($1, $2) as id",
        [hashToken(token), session.user.id],
      );
      return result.rows[0]?.id;
    });
    return reply.code(201).send({ workspaceId });
  });
}

type Client = PoolClient;

export function registerTeamRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
  origin: string,
) {
  const base = "/api/workspaces/:workspaceId";
  type Params = { Params: { workspaceId: string; userId: string } };
  type InviteParams = { Params: { workspaceId: string; invitationId: string } };

  const pendingInvitations = async (client: Client, workspaceId: string) =>
    (
      await client.query(
        `select i.id, i.email, i.role, i.expires_at as "expiresAt", i.created_at as "createdAt",
                u.name as "invitedBy"
         from public.workspace_invitations i join public.auth_users u on u.id = i.invited_by
         where i.workspace_id = $1 and i.accepted_at is null and i.revoked_at is null
           and i.expires_at > statement_timestamp()
         order by i.created_at desc, i.id`,
        [workspaceId],
      )
    ).rows;

  app.get<{ Params: { workspaceId: string } }>(
    `${base}/invitations`,
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        requireAdmin(member);
        return {
          items: await pendingInvitations(client, request.params.workspaceId),
        };
      }),
  );

  app.post<{ Params: { workspaceId: string } }>(
    `${base}/invitations`,
    async (request, reply) => {
      const created = await access(
        request,
        request.params.workspaceId,
        async (client, member) => {
          requireAdmin(member);
          const workspaceId = request.params.workspaceId;
          const input = inviteSchema.parse(request.body);
          const existing = await client.query(
            `select 1 from public.workspace_members m
             join public.auth_users u on u.id = m.user_id
             where m.workspace_id = $1 and lower(u.email) = $2`,
            [workspaceId, input.email],
          );
          if (existing.rowCount)
            throw new ApiError(
              409,
              "CONFLICT",
              "That person is already a member of this workspace.",
            );
          // Resending replaces the earlier link, which stops working immediately.
          await client.query(
            `update public.workspace_invitations set revoked_at = statement_timestamp()
             where workspace_id = $1 and email = $2 and accepted_at is null and revoked_at is null`,
            [workspaceId, input.email],
          );
          const token = randomBytes(32).toString("base64url");
          const result = await client.query<{ id: string; expiresAt: string }>(
            `insert into public.workspace_invitations
               (workspace_id, email, role, token_hash, invited_by, expires_at)
             values ($1, $2, $3, $4, $5, $6) returning id, expires_at as "expiresAt"`,
            [
              workspaceId,
              input.email,
              input.role,
              hashToken(token),
              member.userId,
              new Date(Date.now() + inviteLifetimeMs),
            ],
          );
          return {
            ...result.rows[0],
            email: input.email,
            role: input.role,
            // The fragment is never sent to a server and is removed once the page loads.
            link: `${origin}/#join=${token}`,
          };
        },
      );
      return reply.code(201).send(created);
    },
  );

  app.post<InviteParams>(
    `${base}/invitations/:invitationId/revoke`,
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        requireAdmin(member);
        const result = await client.query(
          `update public.workspace_invitations set revoked_at = statement_timestamp()
           where workspace_id = $1 and id = $2 and accepted_at is null and revoked_at is null`,
          [
            request.params.workspaceId,
            z.uuid().parse(request.params.invitationId),
          ],
        );
        if (!result.rowCount)
          throw new ApiError(404, "NOT_FOUND", "Invitation not found.");
        return { ok: true };
      }),
  );

  app.patch<Params>(`${base}/members/:userId`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) =>
      guarded(async () => {
        const input = z
          .strictObject({ role: z.enum(["admin", "member"]) })
          .parse(request.body);
        await client.query("select public.change_member_role($1, $2, $3, $4)", [
          request.params.workspaceId,
          member.userId,
          request.params.userId,
          input.role,
        ]);
        return { ok: true };
      }),
    ),
  );

  app.post<Params>(`${base}/members/:userId/remove`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) =>
      guarded(async () => {
        const input = z
          .strictObject({ reassignTo: z.string().min(1).max(100).nullable() })
          .parse(request.body);
        await client.query("select public.remove_member($1, $2, $3, $4)", [
          request.params.workspaceId,
          member.userId,
          request.params.userId,
          input.reassignTo,
        ]);
        return { ok: true };
      }),
    ),
  );

  app.get<Params>(`${base}/members/:userId/deals`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      requireAdmin(member);
      const result = await client.query<{ count: number }>(
        `select count(*)::int as count from public.deals
         where workspace_id = $1 and owner_id = $2 and archived_at is null`,
        [request.params.workspaceId, request.params.userId],
      );
      return { count: result.rows[0]?.count ?? 0 };
    }),
  );

  // Handing over ownership re-checks the owner's password, not just the session.
  app.post<{ Params: { workspaceId: string } }>(
    `${base}/transfer-ownership`,
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        if (member.role !== "owner")
          throw new ApiError(
            403,
            "FORBIDDEN",
            "Only the owner can transfer ownership.",
          );
        const input = z
          .strictObject({ userId: z.string().min(1).max(100), password })
          .parse(request.body);
        const account = await client.query<{ password: string | null }>(
          `select password from public.auth_accounts
           where "userId" = $1 and "providerId" = 'credential'`,
          [member.userId],
        );
        const hash = account.rows[0]?.password;
        if (
          !hash ||
          !(await verifyPassword({ hash, password: input.password }))
        )
          throw new ApiError(403, "FORBIDDEN", "Your password is incorrect.");
        return guarded(async () => {
          await client.query("select public.transfer_ownership($1, $2, $3)", [
            request.params.workspaceId,
            member.userId,
            input.userId,
          ]);
          return { ok: true };
        });
      }),
  );
}
