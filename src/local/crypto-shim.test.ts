import { createHash as nodeHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createHash } from "./crypto-shim";

describe("browser sha256", () => {
  it.each([
    "",
    "abc",
    "x".repeat(55),
    "x".repeat(56),
    "x".repeat(64),
    "x".repeat(1000),
    '["Acme","acme.com",null,"héllo ✓"]',
  ])("matches node for %s", (text) => {
    expect(createHash("sha256").update(text).digest("hex")).toBe(
      nodeHash("sha256").update(text).digest("hex"),
    );
  });
});
