import { parseWorkspace, workspaceSchema, type Workspace } from "./model";
import { createEvaluationWorkspace } from "./seed";
const key = "corecrm-evaluation-v1";
export function loadWorkspace(): {
  workspace: Workspace;
  error: string | null;
  snapshot: string | null;
} {
  try {
    const raw = localStorage.getItem(key);
    return {
      workspace: raw
        ? parseWorkspace(JSON.parse(raw))
        : createEvaluationWorkspace(),
      error: null,
      snapshot: raw,
    };
  } catch {
    return {
      workspace: { version: 2, deals: [], companies: [], contacts: [] },
      error:
        "Saved workspace could not be read. Export your browser storage before clearing it; no data has been overwritten.",
      snapshot: null,
    };
  }
}
export function saveWorkspace(
  workspace: Workspace,
  expectedSnapshot: string | null,
): string {
  const valid = workspaceSchema.parse(workspace);
  // shortcut: best-effort stale-tab detection, use server versions/transactions before shared deployment.
  if (localStorage.getItem(key) !== expectedSnapshot)
    throw new Error(
      "This workspace changed in another tab. Your draft is preserved. Reload to load the latest records before saving.",
    );
  const snapshot = JSON.stringify(valid);
  localStorage.setItem(key, snapshot);
  return snapshot;
}
