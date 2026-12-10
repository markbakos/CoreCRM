import { describe, expect, it } from "vitest";
import {
  amountToText,
  formatMoney,
  moveDealInList,
  parseAmount,
  totalsByCurrency,
  type Deal,
} from "./model";

const deal = (
  id: string,
  stageId: string,
  position: number,
  extra = {},
): Deal => ({
  id,
  title: id,
  companyId: null,
  companyName: null,
  contactId: null,
  contactName: null,
  ownerId: null,
  ownerName: null,
  pipelineId: "p",
  stageId,
  position,
  amountMinor: 100,
  currency: "USD",
  expectedCloseOn: null,
  closeReason: null,
  nextTask: null,
  notes: "",
  custom: {},
  tags: [],
  archivedAt: null,
  version: 1,
  ...extra,
});

describe("money", () => {
  it("uses each currency's minor units", () => {
    expect(parseAmount("12.50", "USD")).toEqual({
      ok: true,
      amountMinor: 1250,
    });
    expect(parseAmount("1,200", "JPY")).toEqual({
      ok: true,
      amountMinor: 1200,
    });
    expect(parseAmount("12.5", "EUR")).toEqual({ ok: true, amountMinor: 1250 });
    expect(parseAmount("", "USD")).toEqual({ ok: true, amountMinor: null });
    expect(parseAmount("1.5", "JPY").ok).toBe(false);
    expect(parseAmount("1.234", "USD").ok).toBe(false);
    expect(parseAmount("-1", "USD").ok).toBe(false);
    expect(parseAmount("abc", "USD").ok).toBe(false);
    expect(parseAmount("99999999999999999", "USD").ok).toBe(false);
  });
  it("round-trips and formats", () => {
    expect(amountToText(1250, "USD")).toBe("12.50");
    expect(amountToText(1200, "JPY")).toBe("1200");
    expect(amountToText(null, "USD")).toBe("");
    expect(formatMoney(null, "USD")).toBe("No value");
    expect(formatMoney(1250, "EUR")).toContain("12.50");
  });
  it("never adds different currencies", () => {
    expect(
      totalsByCurrency([
        deal("a", "s", 0, { amountMinor: 500 }),
        deal("b", "s", 1, { amountMinor: 700, currency: "EUR" }),
        deal("c", "s", 2, { amountMinor: 250 }),
        deal("d", "s", 3, { amountMinor: null }),
      ]),
    ).toEqual([
      { currency: "EUR", amountMinor: 700 },
      { currency: "USD", amountMinor: 750 },
    ]);
  });
});

describe("moveDealInList", () => {
  const deals = [deal("a", "s1", 0), deal("b", "s1", 1), deal("c", "s2", 0)];
  it("reorders within a stage without mutating the input", () => {
    const next = moveDealInList(deals, {
      id: "b",
      stageId: "s1",
      beforeId: "a",
    });
    expect(
      next
        ?.filter((d) => d.stageId === "s1")
        .sort((x, y) => x.position - y.position)
        .map((d) => d.id),
    ).toEqual(["b", "a"]);
    expect(deals[1]?.position).toBe(1);
  });
  it("moves across stages to the end or before a peer", () => {
    const end = moveDealInList(deals, {
      id: "a",
      stageId: "s2",
      beforeId: null,
    });
    expect(end?.find((d) => d.id === "a")).toMatchObject({
      stageId: "s2",
      position: 1,
    });
    const before = moveDealInList(deals, {
      id: "a",
      stageId: "s2",
      beforeId: "c",
    });
    expect(before?.find((d) => d.id === "a")?.position).toBe(0);
    expect(before?.find((d) => d.id === "c")?.position).toBe(1);
  });
  it("rejects unknown deals and anchors", () => {
    expect(
      moveDealInList(deals, { id: "x", stageId: "s1", beforeId: null }),
    ).toBeNull();
    expect(
      moveDealInList(deals, { id: "a", stageId: "s2", beforeId: "b" }),
    ).toBeNull();
    expect(
      moveDealInList(deals, { id: "a", stageId: "s1", beforeId: "a" }),
    ).toBeNull();
  });
});
