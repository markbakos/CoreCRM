import { describe, expect, it } from "vitest";
import { buildChecklist } from "./checklist";

const empty = {
  companies: 0,
  contacts: 0,
  deals: 0,
  members: 1,
  pendingInvitations: 0,
};

describe("buildChecklist", () => {
  it("starts with nothing done", () => {
    expect(buildChecklist(empty, "w").map((step) => step.isDone)).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });
  it("derives completion from workspace contents", () => {
    const steps = buildChecklist(
      { ...empty, companies: 2, deals: 1, pendingInvitations: 1 },
      "w",
    );
    expect(steps.map((step) => [step.id, step.isDone])).toEqual([
      ["company", true],
      ["contact", false],
      ["deal", true],
      ["teammate", true],
    ]);
  });
  it("counts an accepted teammate as done", () => {
    expect(buildChecklist({ ...empty, members: 2 }, "w").at(-1)?.isDone).toBe(
      true,
    );
  });
});
