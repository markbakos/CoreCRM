import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";

const healthSchema = z.object({
  schemaVersion: z.number(),
  jobs: z.object({
    queued: z.number(),
    running: z.number(),
    failed: z.number(),
    overdueSeconds: z.number().nullable(),
    recentFailures: z.array(
      z.object({
        kind: z.string(),
        lastError: z.string().nullable(),
        finishedAt: z.string().nullable(),
      }),
    ),
  }),
  mail: z.object({
    configured: z.boolean(),
    sentLast24h: z.number(),
    failedLast24h: z.number(),
    lastError: z.string().nullable(),
  }),
  push: z.object({ devices: z.number() }),
  imports: z.object({ active: z.number() }),
  dataCheck: z
    .object({
      ranAt: z.string(),
      scanned: z.number(),
      problems: z.number(),
      complete: z.boolean(),
      examples: z.array(
        z.object({
          entity: z.string(),
          id: z.string(),
          field: z.string(),
          problem: z.string(),
        }),
      ),
    })
    .nullable(),
});
export type Health = z.infer<typeof healthSchema>;

export const getHealth = (workspaceId: string, signal?: AbortSignal) =>
  apiRequest(`/api/workspaces/${workspaceId}/health`, healthSchema, { signal });
