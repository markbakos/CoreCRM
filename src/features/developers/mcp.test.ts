import { describe, expect, it } from "vitest";
import { assistantSetups, mcpUrl } from "./mcp";

describe("assistant setups", () => {
  const setups = assistantSetups("https://crm.example.com", "crm_live_abc");
  it("points every assistant at the server address with the key", () => {
    expect(mcpUrl("https://crm.example.com")).toBe(
      "https://crm.example.com/mcp",
    );
    for (const setup of setups) {
      expect(setup.code).toContain("https://crm.example.com/mcp");
      expect(setup.code).toContain("Bearer crm_live_abc");
    }
  });
  it("gives valid JSON for the settings files", () => {
    for (const id of ["claude-desktop", "cursor"])
      expect(() =>
        JSON.parse(setups.find((s) => s.id === id)!.code),
      ).not.toThrow();
  });
  it("starts the Claude Code command with the add command", () => {
    expect(setups[0]!.code).toMatch(
      /^claude mcp add --transport http corecrm /,
    );
  });
});
