import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";

const suggestionSchema = z.object({
  id: z.uuid(),
  keyName: z.string(),
  routeId: z.string(),
  summary: z.string(),
  method: z.string(),
  body: z.record(z.string(), z.unknown()).nullable(),
  /** What the record holds now for the fields being changed; null when there is no record to compare with. */
  current: z.record(z.string(), z.unknown()).nullable(),
  /** Names for the ids the suggestion mentions. */
  names: z.record(z.string(), z.string()),
  status: z.enum(["pending", "applied", "failed", "rejected"]),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
  decidedByName: z.string().nullable(),
  rejectReason: z.string().nullable(),
  error: z.string().nullable(),
});
export type Suggestion = z.infer<typeof suggestionSchema>;

const base = (workspaceId: string) =>
  `/api/workspaces/${workspaceId}/suggested-changes`;

export const listSuggestions = (
  workspaceId: string,
  status: "pending" | "decided",
  signal?: AbortSignal,
) =>
  apiRequest(
    `${base(workspaceId)}?status=${status}`,
    z.object({ items: z.array(suggestionSchema) }),
    { signal },
  ).then((value) => value.items);

export const countSuggestions = (workspaceId: string, signal?: AbortSignal) =>
  apiRequest(`${base(workspaceId)}/count`, z.object({ pending: z.number() }), {
    signal,
  }).then((value) => value.pending);

const decide = (
  workspaceId: string,
  id: string,
  action: string,
  body?: object,
) =>
  apiRequest(`${base(workspaceId)}/${id}/${action}`, suggestionSchema, {
    method: "POST",
    body: body ?? {},
    trustServerMessage: true,
  });

export const approveSuggestion = (workspaceId: string, id: string) =>
  decide(workspaceId, id, "approve");
export const rejectSuggestion = (
  workspaceId: string,
  id: string,
  reason: string,
) => decide(workspaceId, id, "reject", reason ? { reason } : {});

export const editSuggestion = (
  workspaceId: string,
  id: string,
  body: Record<string, unknown>,
) =>
  apiRequest(`${base(workspaceId)}/${id}`, suggestionSchema, {
    method: "PATCH",
    body: { body },
    trustServerMessage: true,
  });
