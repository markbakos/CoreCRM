import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  monthWeeks,
  todayText,
  weekdayNames,
} from "./calendarDates";

describe("calendarDates", () => {
  it("adds days across month, year and leap days", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("adds months, clamping to the shorter month", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
  });
  it("lays out whole weeks that start on the chosen day", () => {
    const weeks = monthWeeks("2026-12-11", 1);
    expect(weeks[0]![0]).toBe("2026-11-30"); // Dec 1, 2026 is a Tuesday
    expect(weeks.at(-1)![6]).toBe("2027-01-03");
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    expect(monthWeeks("2026-12-11", 0)[0]![0]).toBe("2026-11-29");
    // February 2026 starts on a Sunday and has exactly four weeks from Sunday.
    expect(monthWeeks("2026-02-10", 0)).toHaveLength(4);
    expect(monthWeeks("2026-02-10", 1)).toHaveLength(5);
  });
  it("names the weekdays from the chosen first day", () => {
    expect(weekdayNames(1, "en")[0]).toBe("Mon");
    expect(weekdayNames(0, "en")[0]).toBe("Sun");
  });
  it("writes today's date as the person's own calendar day", () => {
    expect(todayText(new Date(2026, 11, 1, 23, 59))).toBe("2026-12-01");
  });
});
