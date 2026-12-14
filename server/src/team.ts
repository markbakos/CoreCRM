import { createHash, randomBytes, randomUUID } from "node:crypto";
import { recordAudit } from "./audit.js";
import { fromNodeHeaders } from "better-auth/node";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import type { Auth } from "./auth.js";
import { ApiError } from "./http-errors.js";
import { guarded, throttle } from "./database-guards.js";
import { requireAdmin, type WorkspaceAccess } from "./roles.js";
import { queueMail, type MailOptions } from "./mail.js";
import { notify } from "./notifications.js";
import { renderMail } from "./mail-templates.js";

const inviteLifetimeMs = 7 * 24 * 60 * 60 * 1000;
const password = z.string().min(12).max(128);
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const inviteSchema = z.strictObject({
  email: z.email().trim().toLowerCase().max(254),
  role: z.enum(["admin", "member"]),
});

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export function registerInvitationRoutes(
  app: FastifyInstance,
  auth: Auth,
  pool: Pool,
) {
  // Tells whoever sent an invitation that it was accepted. Never fails the accept itself.
  async function tellInviter(token: string, newcomer: { name: string }) {
    try {
      const invitation = (
        await pool.query<{
          workspace_id: string;
          invited_by: string;
          id: string;
        }>(
          "select workspace_id, invited_by, id from public.workspace_invitations where token_hash = $1",
          [hashToken(token)],
        )
      ).rows[0];
      if (invitation)
        await notify(pool, {
          workspaceId: invitation.workspace_id,
          userId: invitation.invited_by,
          kind: "invitation_accepted",
          title: `${newcomer.name} joined the workspace`,
          dedupeKey: `invitation:${invitation.id}`,
        });
    } catch {
      console.error("Could not notify the person who sent an invitation.");
    }
  }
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
    // The invitation is looked up first: accepting it consumes the link.
    const pending = await pool.query(
      "select 1 from public.workspace_invitations where token_hash = $1",
      [hashToken(input.token)],
    );
    const workspaceId = await guarded(async () => {
      const result = await pool.query<{ id: string }>(
        "select public.accept_invitation($1, $2, $3, $4) as id",
        [hashToken(input.token), randomUUID(), input.name, passwordHash],
      );
      return result.rows[0]?.id;
    });
    if (pending.rowCount) await tellInviter(input.token, { name: input.name });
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
    await tellInviter(token, { name: session.user.name });
    return reply.code(201).send({ workspaceId });
  });
}

type Client = PoolClient;

export function registerTeamRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
  origin: string,
  mail?: MailOptions,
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
          await recordAudit(
            client,
            workspaceId,
            member.userId,
            "member.invited",
            input.email,
            { role: input.role },
          );
          const link = `${origin}/#join=${token}`;
          // Email is optional: when it is off the link shown to the inviter is all there is.
          let emailed: Awaited<ReturnType<typeof queueMail>> = "off";
          if (mail) {
            const names = await client.query<{
              workspace: string;
              inviter: string;
            }>(
              `select w.name as workspace, u.name as inviter from public.workspaces w, public.auth_users u
               where w.id = $1 and u.id = $2`,
              [workspaceId, member.userId],
            );
            const { workspace, inviter } = names.rows[0]!;
            emailed = await queueMail(
              client,
              workspaceId,
              "invitation",
              {
                to: input.email,
                subject: `${inviter} invited you to ${workspace} on CoreCRM`,
                ...renderMail({
                  heading: `Join ${workspace}`,
                  paragraphs: [
                    `${inviter} invited you to ${workspace} on CoreCRM as ${input.role === "admin" ? "an admin" : "a member"}.`,
                    "The link works once, for this email address, and expires in 7 days.",
                  ],
                  button: { label: "Accept the invitation", url: link },
                  footer: "If you were not expecting this, you can ignore it.",
                }),
              },
              mail,
            );
          }
          return {
            ...result.rows[0],
            email: input.email,
            role: input.role,
            emailed,
            // The fragment is never sent to a server and is removed once the page loads.
            link,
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
        await recordAudit(
          client,
          request.params.workspaceId,
          member.userId,
          "invitation.revoked",
          null,
          { invitationId: request.params.invitationId },
        );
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
        await recordAudit(
          client,
          request.params.workspaceId,
          member.userId,
          "member.role_changed",
          request.params.userId,
          { role: input.role },
        );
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
        await recordAudit(
          client,
          request.params.workspaceId,
          member.userId,
          "member.removed",
          request.params.userId,
          { reassignedTo: input.reassignTo },
        );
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
