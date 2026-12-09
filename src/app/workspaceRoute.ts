import type { SettingsSection } from "../features/settings";
import { isLocalMode } from "../shared/lib/appMode";

export type WorkspacePage =
  "pipeline" | "companies" | "contacts" | "settings" | "data";

export interface ListFilters {
  q: string;
  sort: "asc" | "desc";
  archived: "include" | "exclude";
}

export interface WorkspaceRoute {
  page: WorkspacePage;
  section: SettingsSection;
  workspaceId: string | null;
  filters: ListFilters;
}

const pages: readonly WorkspacePage[] = [
  "companies",
  "contacts",
  "settings",
  "data",
];

/** Reads the page, settings section, workspace and list filters from `#page?query`. */
export function parseWorkspaceRoute(hash: string): WorkspaceRoute {
  const [rawPage, query = ""] = hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query);
  const section = params.get("section");
  return {
    page: pages.find((page) => page === rawPage) ?? "pipeline",
    section:
      section === "team" && !isLocalMode
        ? "team"
        : section === "pipelines"
          ? "pipelines"
          : "general",
    workspaceId: params.get("workspace"),
    filters: {
      q: (params.get("q") ?? "").slice(0, 100),
      sort: params.get("sort") === "desc" ? "desc" : "asc",
      archived: params.get("archived") === "include" ? "include" : "exclude",
    },
  };
}
