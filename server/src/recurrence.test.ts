import { describe, expect, it } from "vitest";
import { continues, nextDue, type Recurrence } from "./recurrence.js";
import { reminderAt, zonedToUtc } from "./reminders.js";

const never = { type: "never" } as const;
const rule = (
  r: Partial<Recurrence> & Pick<Recurrence, "unit">,
): Recurrence => ({ every: 1, ends: never, ...r });

describe("nextDue", () => {
  it("repeats daily and every few days", () => {
    expect(nextDue(rule({ unit: "day" }), "2026-12-31")).toBe("2027-01-01");
    expect(nextDue(rule({ unit: "day", every: 10 }), "2026-02-25")).toBe(
      "2026-03-07",
    );
  });
  it("repeats weekly on chosen days, in order, then on the next cycle", () => {
    const r = rule({ unit: "week", weekdays: [1, 3] }); // Mon, Wed
    expect(nextDue(r, "2026-12-07")).toBe("2026-12-09"); // Mon -> Wed
    expect(nextDue(r, "2026-12-09")).toBe("2026-12-14"); // Wed -> next Mon
    expect(
      nextDue(rule({ unit: "week", every: 2, weekdays: [1] }), "2026-12-07"),
    ).toBe("2026-12-21");
    expect(nextDue(rule({ unit: "week" }), "2026-12-07")).toBe("2026-12-14");
    expect(
      nextDue(rule({ unit: "week", every: 2, weekdays: [1, 3] }), "2026-12-09"),
    ).toBe("2026-12-21");
  });
  it("keeps the date each month and shortens for short months", () => {
    expect(nextDue(rule({ unit: "month" }), "2026-01-31")).toBe("2026-02-28");
    expect(nextDue(rule({ unit: "month" }), "2028-01-31")).toBe("2028-02-29");
    expect(nextDue(rule({ unit: "month", every: 12 }), "2028-02-29")).toBe(
      "2029-02-28",
    );
    expect(nextDue(rule({ unit: "month", every: 3 }), "2026-11-15")).toBe(
      "2027-02-15",
    );
  });
  it("keeps the nth weekday of the month, using the last when there is no fifth", () => {
    const r = rule({ unit: "month", monthly: "nth_weekday" });
    expect(nextDue(r, "2026-12-08")).toBe("2027-01-12"); // second Tuesday
    expect(nextDue(r, "2026-12-29")).toBe("2027-01-26"); // fifth Tuesday -> last Tuesday
  });
});

describe("continues", () => {
  it("honours count and end date", () => {
    expect(
      continues(
        rule({ unit: "day", ends: { type: "count", count: 3 } }),
        2,
        "2026-01-01",
      ),
    ).toBe(true);
    expect(
      continues(
        rule({ unit: "day", ends: { type: "count", count: 3 } }),
        3,
        "2026-01-01",
      ),
    ).toBe(false);
    expect(
      continues(
        rule({ unit: "day", ends: { type: "date", on: "2026-01-01" } }),
        1,
        "2026-01-01",
      ),
    ).toBe(true);
    expect(
      continues(
        rule({ unit: "day", ends: { type: "date", on: "2026-01-01" } }),
        1,
        "2026-01-02",
      ),
    ).toBe(false);
  });
});

describe("reminder times", () => {
  it("converts wall-clock time in a zone, across daylight saving", () => {
    expect(
      zonedToUtc("2026-06-01", "09:00", "Europe/Berlin").toISOString(),
    ).toBe("2026-06-01T07:00:00.000Z");
    expect(
      zonedToUtc("2026-12-01", "09:00", "Europe/Berlin").toISOString(),
    ).toBe("2026-12-01T08:00:00.000Z");
    // 02:30 does not exist on 2026-03-29 in Berlin; it lands after the gap.
    expect(
      zonedToUtc("2026-03-29", "02:30", "Europe/Berlin").toISOString(),
    ).toBe("2026-03-29T01:30:00.000Z");
    // 02:30 on 2026-10-25 happens twice; the later one is used.
    expect(
      zonedToUtc("2026-10-25", "02:30", "Europe/Berlin").toISOString(),
    ).toBe("2026-10-25T01:30:00.000Z");
  });
  it("uses 09:00 for a date without time, and a snooze over everything", () => {
    const base = {
      due_on: "2026-06-01",
      due_time: null,
      remind_before_minutes: 60,
      snoozed_until: null,
      time_zone: "UTC",
    };
    expect(reminderAt(base)?.toISOString()).toBe("2026-06-01T08:00:00.000Z");
    const snoozed = new Date("2026-06-01T12:00:00Z");
    expect(reminderAt({ ...base, snoozed_until: snoozed })).toBe(snoozed);
    expect(reminderAt({ ...base, remind_before_minutes: null })).toBeNull();
  });
});
