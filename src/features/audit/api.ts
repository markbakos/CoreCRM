import { z } from "zod";
import type { CursorPage } from "../../shared/hooks/useCursorPage";
import { apiRequest } from "../../shared/lib/apiRequest";

const eventSchema = z.object({
  seq: z.number(),
  id: z.uuid(),
  actorId: z.string().nullable(),
  actorName: z.string().nullable(),
  apiKeyName: z.string().nullable(),
  kind: z.string(),
  subject: z.string().nullable(),
  detail: z.record(z.string(), z.unknown()),
  occurredAt: z.string(),
});
export type AuditEvent = z.infer<typeof eventSchema>;

const pageSchema = z.object({
  items: z.array(eventSchema),
  nextCursor: z.number().nullable(),
});

const base = (workspaceId: string) =>
  `/api/workspaces/${workspaceId}/audit-events`;
const filterQuery = (family: string) =>
  family ? `&kind=${encodeURIComponent(family)}` : "";

export const listAuditEvents = (
  workspaceId: string,
  family: string,
  after: string | null,
  signal: AbortSignal,
): Promise<CursorPage<AuditEvent>> =>
  apiRequest(
    `${base(workspaceId)}?limit=50${filterQuery(family)}${after ? `&after=${after}` : ""}`,
    pageSchema,
    { signal },
  ).then((page) => ({
    items: page.items,
    total: page.items.length,
    nextCursor: page.nextCursor === null ? null : String(page.nextCursor),
  }));

/** Where the browser downloads the log as a spreadsheet; the signed-in cookie authorises it. */
export const auditCsvUrl = (workspaceId: string, family: string) =>
  `${base(workspaceId)}?format=csv&limit=5000${filterQuery(family)}`;
