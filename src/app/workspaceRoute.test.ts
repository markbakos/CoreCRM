import { describe, expect, it } from "vitest";
import { parseWorkspaceRoute } from "./workspaceRoute";

describe("parseWorkspaceRoute", () => {
  it("defaults to My day, or to the chosen landing page, with neutral filters", () => {
    expect(parseWorkspaceRoute("", "pipeline").page).toBe("pipeline");
    expect(parseWorkspaceRoute("")).toEqual({
      page: "home",
      open: null,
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

  it("opens the email section on the server edition", () => {
    expect(parseWorkspaceRoute("#settings?section=email").section).toBe(
      "email",
    );
  });

  it("falls back for unknown pages and sections and bounds the search text", () => {
    const route = parseWorkspaceRoute(
      `#nope?section=other&q=${"x".repeat(150)}`,
    );
    expect(route.page).toBe("home");
    expect(route.section).toBe("general");
    expect(route.filters.q).toHaveLength(100);
  });

  it("reads a record to open and ignores anything malformed", () => {
    const id = "6f1d0f0e-8a52-4c1b-9d4c-0b6b7f4f2a11";
    expect(parseWorkspaceRoute(`#pipeline?open=deal:${id}`).open).toEqual({
      type: "deal",
      id,
    });
    for (const bad of ["deal:x", `thing:${id}`, id, `deal:${id}; drop`])
      expect(parseWorkspaceRoute(`#pipeline?open=${bad}`).open).toBeNull();
  });
});
