import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";
import type { ImportKind, ImportRow } from "./mapping";

const rowStatus = z.discriminatedUnion("status", [
  z.object({ index: z.number().int(), status: z.literal("create") }),
  z.object({
    index: z.number().int(),
    status: z.enum(["duplicate", "invalid"]),
    reason: z.string(),
  }),
]);
const reportSchema = z.object({
  rows: z.array(rowStatus),
  create: z.number().int(),
  duplicate: z.number().int(),
  invalid: z.number().int(),
  created: z.number().int(),
  companiesToCreate: z.number().int().optional(),
  companiesCreated: z.number().int().optional(),
});
export type ImportReport = z.infer<typeof reportSchema>;
export type DuplicateRule = "skip" | "import";

export const maxImportRows = 1000;
export const maxImportBytes = 1_000_000;

export function submitImport(
  workspaceId: string,
  kind: ImportKind,
  rows: readonly ImportRow[],
  options: { dryRun: boolean; duplicates: DuplicateRule },
  signal?: AbortSignal,
) {
  return apiRequest(
    `/api/workspaces/${workspaceId}/imports/${kind}`,
    reportSchema,
    {
      method: "POST",
      body: { rows, ...options },
      trustServerMessage: true,
      signal,
    },
  );
}

export const exportUrl = (workspaceId: string, kind: ImportKind) =>
  `/api/workspaces/${workspaceId}/exports/${kind}`;
