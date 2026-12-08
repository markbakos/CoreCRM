import { describe, expect, it } from "vitest";
import { filterDeals, summarizeDeals, dealSchema } from "./model";
import { seedDeals } from "./seed";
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
  it("rejects unsupported stages and negative money", () => {
    expect(
      dealSchema.safeParse({ ...seedDeals[0], stage: "Unknown" }).success,
    ).toBe(false);
    expect(dealSchema.safeParse({ ...seedDeals[0], amount: -1 }).success).toBe(
      false,
    );
  });
});
