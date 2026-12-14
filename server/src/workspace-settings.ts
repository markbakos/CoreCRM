import type { FastifyInstance } from "fastify";
import { recordAudit } from "./audit.js";
import { z } from "zod";
import { currencyCode } from "./currency.js";
import { ApiError } from "./http-errors.js";
import { requireAdmin, type WorkspaceAccess } from "./roles.js";

const settingsSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  defaultCurrency: currencyCode,
  timeZone: z.string().min(1).max(64).optional(),
  closeReasons: z
    .array(z.string().trim().min(1).max(100))
    .max(20)
    .refine((reasons) => new Set(reasons).size === reasons.length)
    .optional(),
});

export function registerWorkspaceRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const base = "/api/workspaces/:workspaceId";
  type Params = { Params: { workspaceId: string } };

  async function readSettings(
    client: Parameters<Parameters<WorkspaceAccess>[2]>[0],
    workspaceId: string,
    role: string,
  ) {
    const result = await client.query(
      `select id, name, default_currency as "defaultCurrency", time_zone as "timeZone",
         close_reasons as "closeReasons" from public.workspaces where id = $1`,
      [workspaceId],
    );
    if (!result.rowCount)
      throw new ApiError(404, "NOT_FOUND", "Workspace not found.");
    return { ...result.rows[0], role };
  }

  app.get<Params>(`${base}/settings`, async (request) =>
    access(request, request.params.workspaceId, (client, member) =>
      readSettings(client, request.params.workspaceId, member.role),
    ),
  );

  app.patch<Params>(`${base}/settings`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      requireAdmin(member);
      const input = settingsSchema.parse(request.body);
      if (input.timeZone) {
        const zone = await client.query(
          "select 1 from pg_catalog.pg_timezone_names where name = $1",
          [input.timeZone],
        );
        if (!zone.rowCount)
          throw new ApiError(400, "VALIDATION", "Choose a valid time zone.");
      }
      await client.query(
        `update public.workspaces set name = $2, default_currency = $3, time_zone = coalesce($4, time_zone),
           close_reasons = coalesce($5::text[], close_reasons) where id = $1`,
        [
          request.params.workspaceId,
          input.name,
          input.defaultCurrency,
          input.timeZone ?? null,
          input.closeReasons ?? null,
        ],
      );
      await recordAudit(
        client,
        request.params.workspaceId,
        member.userId,
        "workspace.settings_changed",
        input.name,
        { currency: input.defaultCurrency, timeZone: input.timeZone ?? null },
      );
      return readSettings(client, request.params.workspaceId, member.role);
    }),
  );

  // Counts that drive the getting-started checklist; nothing about it is stored.
  app.get<Params>(`${base}/onboarding`, async (request) =>
    access(request, request.params.workspaceId, async (client) => {
      const id = request.params.workspaceId;
      const result = await client.query(
        `select
           (select count(*) from public.companies where workspace_id = $1 and archived_at is null)::int as companies,
           (select count(*) from public.contacts where workspace_id = $1 and archived_at is null)::int as contacts,
           (select count(*) from public.deals where workspace_id = $1 and archived_at is null)::int as deals,
           (select count(*) from public.workspace_members where workspace_id = $1)::int as members,
           (select count(*) from public.workspace_invitations where workspace_id = $1
              and accepted_at is null and revoked_at is null and expires_at > statement_timestamp())::int as "pendingInvitations"`,
        [id],
      );
      return result.rows[0];
    }),
  );

  app.get<Params>(`${base}/members`, async (request) =>
    access(request, request.params.workspaceId, async (client) => {
      const result = await client.query(
        `select u.id as "userId", u.name, u.email, m.role
         from public.workspace_members m join public.auth_users u on u.id = m.user_id
         where m.workspace_id = $1 order by lower(u.name), u.id`,
        [request.params.workspaceId],
      );
      return { items: result.rows };
    }),
  );
}
