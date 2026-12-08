import { describe, expect, it } from "vitest";
import {
  filterDeals,
  summarizeDeals,
  dealSchema,
  moveDealInList,
} from "./model";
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

describe("ordered pipeline moves", () => {
  const ids = (items: readonly { id: string }[]) =>
    items.map((item) => item.id);
  it("moves before a destination anchor without changing other records or the source", () => {
    const source = seedDeals[0]!;
    const anchor = seedDeals.find((deal) => deal.stage === "Proposal")!;
    const next = moveDealInList(seedDeals, {
      id: source.id,
      stage: "Proposal",
      beforeId: anchor.id,
    })!;
    expect(next.find((item) => item.id === source.id)?.stage).toBe("Proposal");
    expect(next.indexOf(next.find((item) => item.id === source.id)!)).toBe(
      next.indexOf(anchor) - 1,
    );
    expect(next.filter((item) => item.id !== source.id)).toEqual(
      seedDeals.filter((item) => item.id !== source.id),
    );
    expect(source.stage).toBe("New");
  });
  it("reorders within a stage and appends to an empty destination", () => {
    const lane = seedDeals.filter((item) => item.stage === "New");
    const source = lane[0]!;
    const last = lane.at(-1)!;
    const next = moveDealInList(seedDeals, {
      id: source.id,
      stage: "New",
      beforeId: null,
    })!;
    expect(ids(next.filter((item) => item.stage === "New"))).toEqual([
      ...ids(lane.slice(1)),
      source.id,
    ]);
    const first = moveDealInList(next, {
      id: last.id,
      stage: "New",
      beforeId: lane[1]!.id,
    })!;
    expect(first.filter((item) => item.stage === "New")[0]?.id).toBe(last.id);
    const empty = moveDealInList(seedDeals, {
      id: source.id,
      stage: "Lost",
      beforeId: null,
    })!;
    expect(empty.filter((item) => item.stage === "Lost")).toHaveLength(1);
  });
  it("uses stable anchors from filtered views and rejects missing or wrong-stage targets", () => {
    const lane = seedDeals.filter((item) => item.stage === "New");
    const source = lane[2]!;
    const target = lane[0]!;
    const next = moveDealInList(seedDeals, {
      id: source.id,
      stage: "New",
      beforeId: target.id,
    })!;
    expect(ids(next.filter((item) => item.stage === "New"))).toEqual([
      source.id,
      lane[0]!.id,
      lane[1]!.id,
    ]);
    expect(
      moveDealInList(seedDeals, {
        id: "missing",
        stage: "New",
        beforeId: null,
      }),
    ).toBeNull();
    expect(
      moveDealInList(seedDeals, {
        id: source.id,
        stage: "Won",
        beforeId: target.id,
      }),
    ).toBeNull();
    expect(
      moveDealInList(seedDeals, {
        id: source.id,
        stage: "New",
        beforeId: "missing",
      }),
    ).toBeNull();
    expect(
      moveDealInList(seedDeals, {
        id: source.id,
        stage: "New",
        beforeId: source.id,
      }),
    ).toBeNull();
  });
});
