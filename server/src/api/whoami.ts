import type { FastifyInstance } from "fastify";
import type { WorkspaceAccess } from "../roles.js";

/** Who is asking and what they may do: the workspace, the person, and the key when one was used. */
export function registerWhoamiRoute(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  app.get<{ Params: { workspaceId: string } }>(
    "/api/workspaces/:workspaceId/whoami",
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        const workspace = (
          await client.query(
            `select id, name, default_currency as currency, time_zone as "timeZone"
             from public.workspaces where id = $1`,
            [request.params.workspaceId],
          )
        ).rows[0];
        const person = (
          await client.query(
            "select id, name from public.auth_users where id = $1",
            [member.userId],
          )
        ).rows[0];
        const key = member.apiKeyId
          ? (
              await client.query(
                `select id, name, prefix, scopes, expires_at as "expiresAt"
                 from public.api_keys where id = $1`,
                [member.apiKeyId],
              )
            ).rows[0]
          : null;
        return { workspace, person: { ...person, role: member.role }, key };
      }),
  );
}
