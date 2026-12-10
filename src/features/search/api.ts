import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";

export const hitSchema = z.object({
  type: z.enum(["company", "contact", "deal", "task", "note"]),
  id: z.uuid(),
  title: z.string(),
  subtitle: z.string(),
  recordType: z.enum(["company", "contact", "deal"]).nullable(),
  recordId: z.uuid().nullable(),
});
export type SearchHit = z.infer<typeof hitSchema>;

export function searchWorkspace(
  workspaceId: string,
  query: string,
  signal: AbortSignal,
) {
  return apiRequest(
    `/api/workspaces/${workspaceId}/search?${new URLSearchParams({ q: query })}`,
    z.object({ items: z.array(hitSchema) }),
    { signal },
  ).then((value) => value.items);
}
