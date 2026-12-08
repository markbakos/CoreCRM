import { beforeEach, describe, expect, it, vi } from "vitest";
import { seedDeals } from "../pipeline";
import {
  parseWorkspace,
  resolveDeals,
  workspaceSchema,
  upsertRecord,
} from "./model";
import { createEvaluationWorkspace } from "./seed";
import { loadWorkspace, saveWorkspace } from "./storage";
describe("relationship integrity", () => {
  it("keeps stable links across renames without mutating source deals", () => {
    const workspace = createEvaluationWorkspace();
    const company = workspace.companies[0]!;
    const contact = workspace.contacts[0]!;
    const next = {
      ...workspace,
      companies: upsertRecord(workspace.companies, {
        ...company,
        name: "Renamed company",
      }),
      contacts: upsertRecord(workspace.contacts, {
        ...contact,
        name: "Renamed person",
      }),
    };
    expect(resolveDeals(next)[0]).toMatchObject({
      company: "Renamed company",
      contact: "Renamed person",
    });
    expect(workspace.deals[0]?.company).toBe("Forma Studio");
  });
  it("rejects orphan references, duplicate IDs and inconsistent company/contact links", () => {
    const workspace = createEvaluationWorkspace();
    expect(
      workspaceSchema.safeParse({ ...workspace, companies: [] }).success,
    ).toBe(false);
    expect(
      workspaceSchema.safeParse({
        ...workspace,
        companies: [...workspace.companies, workspace.companies[0]],
      }).success,
    ).toBe(false);
    const contact = workspace.contacts[0]!;
    expect(
      workspaceSchema.safeParse({
        ...workspace,
        contacts: upsertRecord(workspace.contacts, {
          ...contact,
          companyId: workspace.companies[1]!.id,
        }),
      }).success,
    ).toBe(false);
  });
  it("preserves archived links and supports legacy data without guessing links", () => {
    const workspace = createEvaluationWorkspace();
    const company = workspace.companies[0]!;
    expect(
      workspaceSchema.safeParse({
        ...workspace,
        companies: upsertRecord(workspace.companies, {
          ...company,
          archivedAt: new Date().toISOString(),
        }),
      }).success,
    ).toBe(true);
    const legacy = parseWorkspace({ version: 1, deals: seedDeals });
    expect(legacy.companies).toEqual([]);
    expect(legacy.deals).toEqual(seedDeals);
    expect(() => parseWorkspace({ version: 3, deals: seedDeals })).toThrow();
  });
});
describe("workspace storage safety", () => {
  const storage = new Map<string, string>();
  beforeEach(() => {
    storage.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
  });
  it("round trips linked records and rejects stale writes", () => {
    const initial = loadWorkspace();
    const snapshot = saveWorkspace(initial.workspace, initial.snapshot);
    expect(loadWorkspace().workspace).toEqual(initial.workspace);
    expect(() => saveWorkspace(initial.workspace, null)).toThrow("another tab");
    expect(storage.get("corecrm-evaluation-v1")).toBe(snapshot);
  });
  it("does not overwrite corrupted or unsupported saved data on read", () => {
    for (const raw of ["{broken", '{"version":9,"deals":[]}']) {
      storage.set("corecrm-evaluation-v1", raw);
      expect(loadWorkspace().error).toContain("no data has been overwritten");
      expect(storage.get("corecrm-evaluation-v1")).toBe(raw);
    }
  });
  it("leaves storage intact on validation and quota errors", () => {
    const workspace = createEvaluationWorkspace();
    expect(() => saveWorkspace({ ...workspace, contacts: [] }, null)).toThrow();
    expect(storage.size).toBe(0);
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    });
    expect(() => saveWorkspace(workspace, null)).toThrow("quota");
  });
});
