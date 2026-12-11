import { describe, expect, it } from "vitest";
import {
  dateAfter,
  describeRecurrence,
  dueChip,
  formatDue,
  type Task,
} from "./model";

const task = (extra: Partial<Task>): Task => ({
  id: "6f1d0f0e-8a52-4c1b-9d4c-0b6b7f4f2a11",
  title: "Call",
  assigneeId: null,
  assigneeName: null,
  dueOn: "2027-03-05",
  remindBeforeMinutes: null,
  snoozedUntil: null,
  recurrence: null,
  dueTime: null,
  completedAt: null,
  companyId: null,
  contactId: null,
  dealId: null,
  recordName: null,
  recordType: null,
  bucket: "upcoming",
  version: 1,
  ...extra,
});

describe("task dates", () => {
  it("formats a calendar date without shifting it by time zone", () => {
    expect(formatDue("2027-03-05", null)).toMatch(/5/);
    expect(formatDue("2027-03-05", "09:30")).toMatch(/09:30$/);
    expect(formatDue(null, null)).toBe("No date");
  });

  it("labels the bucket and colours overdue and today", () => {
    expect(dueChip(task({ bucket: "overdue" }))).toEqual({
      text: "Overdue",
      variant: "danger",
    });
    expect(dueChip(task({ bucket: "today", dueTime: "09:00" }))).toEqual({
      text: "Today, 09:00",
      variant: "warning",
    });
    expect(dueChip(task({ bucket: "done" })).variant).toBe("success");
    expect(dueChip(task({ bucket: "later" })).variant).toBe("neutral");
  });

  it("counts days across month ends", () => {
    expect(dateAfter(1, new Date(2027, 0, 31))).toBe("2027-02-01");
    expect(dateAfter(7, new Date(2027, 11, 28))).toBe("2028-01-04");
  });
});

describe("describeRecurrence", () => {
  it("says what repeats and when it stops", () => {
    expect(
      describeRecurrence({ unit: "day", every: 1, ends: { type: "never" } }),
    ).toBe("Every day");
    expect(
      describeRecurrence({
        unit: "week",
        every: 2,
        weekdays: [3, 1, 0],
        ends: { type: "count", count: 4 },
      }),
    ).toBe("Every 2 weeks on Mon, Wed, Sun, 4 times");
    expect(
      describeRecurrence({
        unit: "month",
        every: 1,
        monthly: "nth_weekday",
        ends: { type: "date", on: "2027-01-31" },
      }),
    ).toBe("Every month on the same weekday, until 2027-01-31");
  });
});
