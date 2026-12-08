import { describe, expect, it, vi, beforeEach } from "vitest";
import { filterDeals, summarizeDeals, workspaceSchema } from "./model";
import { seedDeals } from "./seed";
import { loadWorkspace, saveWorkspace } from "./storage";
describe("pipeline semantics", () => {
  it("filters from the source without mutation and combines owner and text", () => {
    expect(filterDeals(seedDeals, " FORMA ", "Alex Morgan")).toHaveLength(1);
    expect(filterDeals(seedDeals, "forma", "Jamie Chen")).toHaveLength(0);
    expect(seedDeals).toHaveLength(10);
  });
  it("keeps won values separate and counts unscheduled open deals", () => {
    expect(summarizeDeals(seedDeals)).toEqual({
      openCount: 9,
      openValue: 137900,
      missingAction: 1,
      wonValue: 4500,
    });
  });
  it("rejects malformed or unsupported saved data at the boundary", () => {
    expect(
      workspaceSchema.safeParse({ version: 2, deals: seedDeals }).success,
    ).toBe(false);
    expect(
      workspaceSchema.safeParse({
        version: 1,
        deals: [{ ...seedDeals[0], stage: "Unknown" }],
      }).success,
    ).toBe(false);
    expect(
      workspaceSchema.safeParse({
        version: 1,
        deals: [{ ...seedDeals[0], amount: -1 }],
      }).success,
    ).toBe(false);
  });
});
describe("local evaluation persistence", () => {
  const storage = new Map<string, string>();
  beforeEach(() => {
    storage.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
  });
  it("round trips edits and never overwrites corrupt storage on load", () => {
    saveWorkspace(seedDeals);
    expect(loadWorkspace().deals).toEqual(seedDeals);
    storage.set("corecrm-evaluation-v1", "{broken");
    expect(loadWorkspace().error).toContain("no data has been overwritten");
    expect(storage.get("corecrm-evaluation-v1")).toBe("{broken");
  });
  it("propagates quota failures instead of pretending a save succeeded", () => {
    vi.stubGlobal("localStorage", {
      setItem: () => {
        throw new Error("quota");
      },
    });
    expect(() => saveWorkspace(seedDeals)).toThrow("quota");
  });
});
