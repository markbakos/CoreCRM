import { describe, expect, it } from "vitest";
import { parseWorkspaceRoute } from "./workspaceRoute";

describe("parseWorkspaceRoute", () => {
  it("defaults to the pipeline with neutral filters", () => {
    expect(parseWorkspaceRoute("")).toEqual({
      page: "pipeline",
      section: "general",
      workspaceId: null,
      filters: { q: "", sort: "asc", archived: "exclude" },
    });
  });

  it("reads page, workspace, section and filters", () => {
    const route = parseWorkspaceRoute(
      "#settings?section=team&workspace=w1&q=acme&sort=desc&archived=include",
    );
    expect(route).toMatchObject({
      page: "settings",
      section: "team",
      workspaceId: "w1",
      filters: { q: "acme", sort: "desc", archived: "include" },
    });
  });

  it("falls back for unknown pages and sections and bounds the search text", () => {
    const route = parseWorkspaceRoute(
      `#nope?section=other&q=${"x".repeat(150)}`,
    );
    expect(route.page).toBe("pipeline");
    expect(route.section).toBe("general");
    expect(route.filters.q).toHaveLength(100);
  });
});
