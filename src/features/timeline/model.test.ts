import { describe, expect, it } from "vitest";
import { describeActivity, type Activity } from "./model";

const event = (
  kind: string,
  payload: Record<string, unknown> = {},
): Activity => ({
  seq: 1,
  id: "6f1d0f0e-8a52-4c1b-9d4c-0b6b7f4f2a11",
  kind,
  payload,
  occurredAt: "2027-01-01T00:00:00Z",
  actorId: null,
  actorName: null,
  note: null,
});

describe("describeActivity", () => {
  it("says what happened in a sentence", () => {
    expect(describeActivity(event("created"), "deal")).toBe(
      "created this deal",
    );
    expect(
      describeActivity(
        event("stage_changed", { from: "New", to: "Won" }),
        "deal",
      ),
    ).toBe("moved it from New to Won");
    expect(
      describeActivity(
        event("owner_changed", { from: null, to: "Sam" }),
        "deal",
      ),
    ).toBe("assigned it to Sam");
    expect(
      describeActivity(
        event("owner_changed", { from: "Sam", to: null }),
        "deal",
      ),
    ).toBe("removed the owner");
    expect(
      describeActivity(event("task_completed", { title: "Call" }), "contact"),
    ).toBe("completed the task “Call”");
  });

  it("formats values in their own currency and survives odd payloads", () => {
    expect(
      describeActivity(
        event("amount_changed", {
          from: null,
          fromCurrency: "USD",
          to: 250000,
          toCurrency: "USD",
        }),
        "deal",
      ),
    ).toMatch(/from no value to .*2,500/);
    expect(describeActivity(event("stage_changed", {}), "deal")).toContain(
      "a removed stage",
    );
    expect(describeActivity(event("something_new"), "company")).toBe(
      "updated this record",
    );
  });
});
