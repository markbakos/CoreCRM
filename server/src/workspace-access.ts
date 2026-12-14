import { fromNodeHeaders } from "better-auth/node";
import type { Pool } from "pg";
import { z } from "zod";
import type { Auth } from "./auth.js";
import { bearerOf, runWithKey } from "./api/bearer.js";
import { ApiError } from "./http-errors.js";

export { requireAdmin } from "./roles.js";
export type {
  WorkspaceAccess,
  WorkspaceMember,
  WorkspaceRole,
} from "./roles.js";
import type { WorkspaceAccess, WorkspaceRole } from "./roles.js";

export function createWorkspaceAccess(auth: Auth, pool: Pool): WorkspaceAccess {
  return async (request, workspaceId, work) => {
    // A request that brings an API key is judged by the key alone; a cookie sent with it is ignored.
    if (bearerOf(request) !== undefined)
      return runWithKey(pool, request, workspaceId, work);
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
