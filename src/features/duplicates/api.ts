import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";

const base = (workspaceId: string) => `/api/workspaces/${workspaceId}`;
export type MergeEntity = "company" | "contact";

const matchSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  reason: z.string(),
});
export type DuplicateMatch = z.infer<typeof matchSchema>;

export type DuplicateProbe = {
  entity: MergeEntity;
  name?: string;
  domain?: string;
  email?: string;
  phone?: string;
  emails?: string[];
  phones?: string[];
  companyId?: string | null;
  excludeId?: string;
};

export function checkDuplicates(
  workspaceId: string,
  probe: DuplicateProbe,
  signal?: AbortSignal,
) {
  return apiRequest(
    `${base(workspaceId)}/duplicates/check`,
    z.object({ items: z.array(matchSchema) }).transform((v) => v.items),
    { method: "POST", body: probe, signal },
  );
}

// Records in a group are shown as the lists show them; only a few fields are read here.
const recordSchema = z.looseObject({ id: z.uuid(), name: z.string() });
export type DuplicateRecord = z.infer<typeof recordSchema>;

const groupSchema = z.object({
  rule: z.string(),
  reason: z.string(),
  key: z.string(),
  records: z.array(recordSchema),
});
export type DuplicateGroup = z.infer<typeof groupSchema>;

export function getDuplicateGroups(
  workspaceId: string,
  entity: MergeEntity,
  signal?: AbortSignal,
) {
  return apiRequest(
    `${base(workspaceId)}/duplicates?entity=${entity}`,
    z.object({ items: z.array(groupSchema) }).transform((v) => v.items),
    { signal },
  );
}

export type MergePick = Record<string, "survivor" | "merged" | "both">;

export function mergeRecords(
  workspaceId: string,
  input: {
    entity: MergeEntity;
    survivorId: string;
    mergedId: string;
    pick: MergePick;
  },
) {
  return apiRequest(
    `${base(workspaceId)}/duplicates/merge`,
    z.object({ mergeId: z.uuid() }),
    { method: "POST", body: input, trustServerMessage: true },
  );
}

const recentMergeSchema = z.object({
  id: z.uuid(),
  mergedAt: z.string(),
  mergedBy: z.string().nullable(),
  survivorName: z.string(),
  mergedName: z.string(),
});
export type RecentMerge = z.infer<typeof recentMergeSchema>;

export function getRecentMerges(
  workspaceId: string,
  entity: MergeEntity,
  signal?: AbortSignal,
) {
  return apiRequest(
    `${base(workspaceId)}/merges?entity=${entity}`,
    z.object({ items: z.array(recentMergeSchema) }).transform((v) => v.items),
    { signal },
  );
}

export function undoMerge(workspaceId: string, mergeId: string) {
  return apiRequest(
    `${base(workspaceId)}/merges/${mergeId}/undo`,
    z.unknown(),
    { method: "POST", trustServerMessage: true },
  );
}
