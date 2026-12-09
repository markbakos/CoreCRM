import { fromNodeHeaders } from "better-auth/node";
import type { FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import type { Auth } from "./auth.js";
import { ApiError } from "./http-errors.js";

export type WorkspaceRole = "owner" | "admin" | "member";
export type WorkspaceMember = { userId: string; role: WorkspaceRole };

export type WorkspaceAccess = <T>(
  request: FastifyRequest,
  workspaceId: string,
  work: (client: PoolClient, member: WorkspaceMember) => Promise<T>,
) => Promise<T>;

export function requireAdmin(member: WorkspaceMember) {
  if (member.role === "member")
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Only workspace owners and admins can do this.",
    );
}

export function createWorkspaceAccess(auth: Auth, pool: Pool): WorkspaceAccess {
  return async (request, workspaceId, work) => {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
    });
    if (!session)
      throw new ApiError(401, "UNAUTHENTICATED", "Sign in to continue.");
    if (!z.uuid().safeParse(workspaceId).success)
      throw new ApiError(404, "NOT_FOUND", "Workspace not found.");
    const client = await pool.connect();
    try {
      await client.query("begin");
      const membership = await client.query<{ role: WorkspaceRole }>(
        "select role from public.workspace_members where workspace_id = $1 and user_id = $2",
        [workspaceId, session.user.id],
      );
      const role = membership.rows[0]?.role;
      if (!role) throw new ApiError(404, "NOT_FOUND", "Workspace not found.");
      const result = await work(client, { userId: session.user.id, role });
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  };
}
