import type { FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { ApiError } from "./http-errors.js";

export type WorkspaceRole = "owner" | "admin" | "member";
export type WorkspaceMember = {
  userId: string;
  role: WorkspaceRole;
  /** Set when the request used an API key. */
  apiKeyId?: string;
};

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
