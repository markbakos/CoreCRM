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
