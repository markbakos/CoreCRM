import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";

const progressSchema = z.object({
  companies: z.number().int(),
  contacts: z.number().int(),
  deals: z.number().int(),
  members: z.number().int(),
  pendingInvitations: z.number().int(),
});
export type WorkspaceProgress = z.infer<typeof progressSchema>;

export const getWorkspaceProgress = (
  workspaceId: string,
  signal?: AbortSignal,
) =>
  apiRequest(`/api/workspaces/${workspaceId}/onboarding`, progressSchema, {
    signal,
  });
