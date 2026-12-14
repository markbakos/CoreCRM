import { describe, expect, it } from "vitest";
import { dueReminders, reminderKey, reminderTime } from "./dueReminders";
import type { Task } from "./model";

const task = (extra: Partial<Task>): Task => ({
  id: "6f1d0f0e-8a52-4c1b-9d4c-0b6b7f4f2a11",
  title: "Call",
  assigneeId: null,
  assigneeName: null,
  dueOn: "2027-03-05",
  dueTime: "10:00",
  completedAt: null,
  remindBeforeMinutes: 60,
  snoozedUntil: null,
  recurrence: null,
  companyId: null,
  contactId: null,
  dealId: null,
  recordName: null,
  recordType: null,
  bucket: "upcoming",
  version: 1,
  ...extra,
});
const local = (hour: number, minute = 0, day = 5) =>
  new Date(2027, 2, day, hour, minute);

describe("dueReminders", () => {
  it("works out the time from the due time and offset, with 09:00 when there is no time", () => {
    expect(reminderTime(task({}))).toEqual(local(9));
    expect(
      reminderTime(task({ dueTime: null, remindBeforeMinutes: 0 })),
    ).toEqual(local(9));
    expect(reminderTime(task({ remindBeforeMinutes: null }))).toBeNull();
    expect(reminderTime(task({ dueOn: null }))).toBeNull();
  });
  it("prefers a snooze", () => {
    const until = local(14).toISOString();
    expect(reminderTime(task({ snoozedUntil: until }))).toEqual(local(14));
  });
  it("returns a task once its time has come, not before", () => {
    expect(dueReminders([task({})], local(8, 59), new Set())).toEqual([]);
    expect(dueReminders([task({})], local(9), new Set())).toHaveLength(1);
  });
  it("skips shown, finished and stale reminders", () => {
    const t = task({});
    const shown = new Set([reminderKey(t, local(9))]);
    expect(dueReminders([t], local(9, 5), shown)).toEqual([]);
    expect(
      dueReminders(
        [task({ completedAt: "2027-03-05T08:00:00Z" })],
        local(9, 5),
        new Set(),
      ),
    ).toEqual([]);
    expect(dueReminders([t], local(9, 5, 7), new Set())).toEqual([]);
  });
  it("shows a snoozed task again at the new time", () => {
    const t = task({});
    const shown = new Set([reminderKey(t, local(9))]);
    const snoozed = task({ snoozedUntil: local(11).toISOString() });
    expect(dueReminders([snoozed], local(11, 1), shown)).toHaveLength(1);
  });
});
