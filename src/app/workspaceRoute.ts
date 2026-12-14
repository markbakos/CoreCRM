import type { SettingsSection } from "../features/settings";
import { isLocalMode } from "../shared/lib/appMode";

export type WorkspacePage =
  | "home"
  | "pipeline"
  | "companies"
  | "contacts"
  | "duplicates"
  | "calendar"
  | "notifications"
  | "suggestions"
  | "settings"
  | "data";

export interface ListFilters {
  q: string;
  sort: "asc" | "desc";
  archived: "include" | "exclude";
}

export interface RecordTarget {
  type: "company" | "contact" | "deal";
  id: string;
}

export interface WorkspaceRoute {
  page: WorkspacePage;
  /** A record the page should open as soon as it has loaded (`open=deal:<id>`). */
  open: RecordTarget | null;
  section: SettingsSection;
  workspaceId: string | null;
  filters: ListFilters;
}

const pages: readonly WorkspacePage[] = [
  "home",
  "pipeline",
  "companies",
  "contacts",
  "duplicates",
  "calendar",
  "notifications",
  "suggestions",
  "settings",
  "data",
];

const openPattern =
  /^(company|contact|deal):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** Reads the page, settings section, workspace and list filters from `#page?query`. */
export function parseWorkspaceRoute(
  hash: string,
  landing: "home" | "pipeline" = "home",
): WorkspaceRoute {
  const [rawPage, query = ""] = hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query);
  const section = params.get("section");
  return {
    page:
      pages.find(
        (page) =>
          page === rawPage &&
          !(
            isLocalMode &&
            (page === "notifications" || page === "suggestions")
          ),
      ) ?? landing,
    open: (() => {
      const match = openPattern.exec(params.get("open") ?? "");
      return match
        ? {
            type: match[1] as RecordTarget["type"],
            id: match[2]!.toLowerCase(),
          }
        : null;
    })(),
    section:
      (section === "team" ||
        section === "email" ||
        section === "developers" ||
        section === "audit" ||
        section === "health") &&
      !isLocalMode
        ? section
        : section === "pipelines" || section === "fields"
          ? section
          : "general",
    workspaceId: params.get("workspace"),
    filters: {
      q: (params.get("q") ?? "").slice(0, 100),
      sort: params.get("sort") === "desc" ? "desc" : "asc",
      archived: params.get("archived") === "include" ? "include" : "exclude",
    },
  };
}
