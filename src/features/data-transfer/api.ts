import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";
import type { ImportKind, ImportRow } from "./mapping";

const rowStatus = z.discriminatedUnion("status", [
  z.object({
    index: z.number().int(),
    status: z.enum(["create", "update"]),
  }),
  z.object({
    index: z.number().int(),
    status: z.enum(["duplicate", "invalid", "missing"]),
    reason: z.string(),
  }),
]);
const reportSchema = z.object({
  rows: z.array(rowStatus),
  create: z.number().int(),
  update: z.number().int(),
  duplicate: z.number().int(),
  invalid: z.number().int(),
  missing: z.number().int(),
  created: z.number().int(),
  updated: z.number().int(),
  companiesToCreate: z.number().int().optional(),
  companiesCreated: z.number().int().optional(),
});
export type ImportReport = z.infer<typeof reportSchema>;
export type DuplicateRule = "skip" | "import";
/** Add new records only, change the ones that match, or both. */
export type ImportMode = "create" | "update" | "upsert";

export const maxImportRows = 10_000;
export const maxImportBytes = 10_000_000;

export function submitImport(
  workspaceId: string,
  kind: ImportKind,
  rows: readonly ImportRow[],
  options: { dryRun: boolean; duplicates: DuplicateRule; mode: ImportMode },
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

/** Fetches a CSV export of every company or contact (archived ones included), or only what a saved view shows. */
export async function fetchExport(
  workspaceId: string,
  kind: ImportKind,
  viewId?: string,
) {
  const response = await fetch(
    `/api/workspaces/${workspaceId}/exports/${kind}${viewId ? `?viewId=${viewId}` : ""}`,
    {
      credentials: "same-origin",
      cache: "no-store",
    },
  );
  if (!response.ok) throw new Error("The export could not be created.");
  return response.blob();
}

/** The whole workspace as one JSON file: settings, fields, tags, records, tasks, notes, history and shared views. */
export async function fetchWorkspaceFile(workspaceId: string) {
  const response = await fetch(
    `/api/workspaces/${workspaceId}/export/workspace`,
    {
      credentials: "same-origin",
      cache: "no-store",
    },
  );
  if (response.status === 403 || response.status === 404)
    throw new Error("Only owners and admins can export a workspace.");
  if (!response.ok)
    throw new Error("The export could not be created. Try again.");
  return response.blob();
}

const workspaceImportResult = z.object({
  imported: z.record(z.string(), z.number()),
});

export function importWorkspaceFile(workspaceId: string, file: unknown) {
  return apiRequest(
    `/api/workspaces/${workspaceId}/import/workspace`,
    workspaceImportResult,
    { method: "POST", body: file, trustServerMessage: true },
  );
}
