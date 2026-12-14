import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";

const invitationSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  role: z.enum(["admin", "member"]),
  expiresAt: z.iso.datetime({ offset: true }),
  createdAt: z.iso.datetime({ offset: true }).optional(),
  invitedBy: z.string().optional(),
});
const createdSchema = invitationSchema.extend({
  link: z.string(),
  /** Whether the invitation was also emailed, when email is set up. */
  emailed: z.enum(["queued", "off", "limited"]).optional(),
});
const lookupSchema = z.object({
  workspace: z.string(),
  role: z.enum(["admin", "member"]),
  email: z.string(),
  invitedBy: z.string(),
  hasAccount: z.boolean(),
});
const okSchema = z.object({ ok: z.literal(true) });
const countSchema = z.object({ count: z.number().int().nonnegative() });
const acceptedSchema = z.object({ workspaceId: z.uuid() });

export type Invitation = z.infer<typeof invitationSchema>;
export type CreatedInvitation = z.infer<typeof createdSchema>;
export type InvitationPreview = z.infer<typeof lookupSchema>;
export type InviteRole = "admin" | "member";

// Operations on one workspace's team.
export interface TeamApi {
  getInvitations(signal?: AbortSignal): Promise<Invitation[]>;
  invite(email: string, role: InviteRole): Promise<CreatedInvitation>;
  revokeInvitation(id: string): Promise<void>;
  changeRole(userId: string, role: InviteRole): Promise<void>;
  countOwnedDeals(userId: string): Promise<number>;
  removeMember(userId: string, reassignTo: string | null): Promise<void>;
  transferOwnership(userId: string, password: string): Promise<void>;
}

export function createServerTeamApi(workspaceId: string): TeamApi {
  const base = `/api/workspaces/${workspaceId}`;
  return {
    getInvitations: (signal) =>
      apiRequest(
        `${base}/invitations`,
        z.object({ items: z.array(invitationSchema) }),
        { signal },
      ).then((result) => result.items),
    invite: (email, role) =>
      apiRequest(`${base}/invitations`, createdSchema, {
        trustServerMessage: true,
        method: "POST",
        body: { email, role },
      }),
    revokeInvitation: (id) =>
      apiRequest(`${base}/invitations/${id}/revoke`, okSchema, {
        trustServerMessage: true,
        method: "POST",
        body: {},
      }).then(() => undefined),
    changeRole: (userId, role) =>
      apiRequest(`${base}/members/${userId}`, okSchema, {
        trustServerMessage: true,
        method: "PATCH",
        body: { role },
      }).then(() => undefined),
    countOwnedDeals: (userId) =>
      apiRequest(`${base}/members/${userId}/deals`, countSchema).then(
        (result) => result.count,
      ),
    removeMember: (userId, reassignTo) =>
      apiRequest(`${base}/members/${userId}/remove`, okSchema, {
        trustServerMessage: true,
        method: "POST",
        body: { reassignTo },
      }).then(() => undefined),
    transferOwnership: (userId, password) =>
      apiRequest(`${base}/transfer-ownership`, okSchema, {
        trustServerMessage: true,
        method: "POST",
        body: { userId, password },
      }).then(() => undefined),
  };
}

// Invitation links are opened before the person has an account or a session.
export const invitationLinks = {
  lookup: (token: string) =>
    apiRequest("/api/invitations/lookup", lookupSchema, {
      trustServerMessage: true,
      method: "POST",
      body: { token },
    }),
  accept: (input: { token: string; name: string; password: string }) =>
    apiRequest("/api/invitations/accept", acceptedSchema, {
      trustServerMessage: true,
      method: "POST",
      body: input,
    }),
  acceptSignedIn: (token: string) =>
    apiRequest("/api/invitations/accept-signed-in", acceptedSchema, {
      trustServerMessage: true,
      method: "POST",
      body: { token },
    }),
};
