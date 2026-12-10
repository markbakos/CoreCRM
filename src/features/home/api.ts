import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";

export const homeSchema = z.object({
  counts: z.object({
    overdue: z.number(),
    today: z.number(),
    upcoming: z.number(),
  }),
  dealsWithoutTask: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      companyName: z.string().nullable(),
      amountMinor: z.number().nullable(),
      currency: z.string(),
      stageName: z.string(),
    }),
  ),
  recent: z.array(
    z.object({
      seq: z.number(),
      kind: z.string(),
      payload: z.record(z.string(), z.unknown()),
      occurredAt: z.string(),
      actorName: z.string().nullable(),
      subjectType: z.enum(["company", "contact", "deal"]),
      subjectId: z.uuid(),
      subjectName: z.string().nullable(),
    }),
  ),
});
export type Home = z.infer<typeof homeSchema>;

export function getHome(workspaceId: string, signal: AbortSignal) {
  return apiRequest(`/api/workspaces/${workspaceId}/home`, homeSchema, {
    signal,
  });
}
