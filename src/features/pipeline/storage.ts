import { workspaceSchema, type Deal } from "./model";
import { seedDeals } from "./seed";
const key = "corecrm-evaluation-v1";
export function loadWorkspace(): { deals: Deal[]; error: string | null } {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { deals: seedDeals, error: null };
    return { deals: workspaceSchema.parse(JSON.parse(raw)).deals, error: null };
  } catch {
    return {
      deals: [],
      error:
        "Saved workspace could not be read. Export your browser storage before clearing it; no data has been overwritten.",
    };
  }
}
export function saveWorkspace(deals: Deal[]) {
  const workspace = workspaceSchema.parse({ version: 1, deals });
  localStorage.setItem(key, JSON.stringify(workspace));
}
