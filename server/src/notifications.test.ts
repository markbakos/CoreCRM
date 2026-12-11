import { describe, expect, it } from "vitest";
import { quietUntil } from "./notifications.js";

describe("quietUntil", () => {
  const at = (iso: string) => new Date(iso);
  it("is null outside the quiet window", () => {
    expect(
      quietUntil(at("2026-06-01T12:00:00Z"), "UTC", "22:00", "07:00"),
    ).toBeNull();
    expect(
      quietUntil(at("2026-06-01T12:00:00Z"), "UTC", null, null),
    ).toBeNull();
  });
  it("holds until the window ends, including across midnight", () => {
    expect(
      quietUntil(
        at("2026-06-01T23:30:00Z"),
        "UTC",
        "22:00",
        "07:00",
      )?.toISOString(),
    ).toBe("2026-06-02T07:00:00.000Z");
    expect(
      quietUntil(
        at("2026-06-01T03:00:00Z"),
        "UTC",
        "22:00",
        "07:00",
      )?.toISOString(),
    ).toBe("2026-06-01T07:00:00.000Z");
    expect(
      quietUntil(
        at("2026-06-01T13:00:00Z"),
        "UTC",
        "12:00",
        "14:00",
      )?.toISOString(),
    ).toBe("2026-06-01T14:00:00.000Z");
  });
  it("uses the person's own clock", () => {
    // 23:30 UTC is 01:30 in Berlin (summer), inside 22:00-07:00 there, which ends 07:00 Berlin = 05:00 UTC.
    expect(
      quietUntil(
        at("2026-06-01T23:30:00Z"),
        "Europe/Berlin",
        "22:00",
        "07:00",
      )?.toISOString(),
    ).toBe("2026-06-02T05:00:00.000Z");
    // 12:00 UTC is 08:00 in New York: outside.
    expect(
      quietUntil(
        at("2026-06-01T12:00:00Z"),
        "America/New_York",
        "22:00",
        "07:00",
      ),
    ).toBeNull();
  });
});
