import { z } from "zod";

// Repeating rules work on calendar dates only, so time zones and daylight saving never move a task to another day.
export const recurrenceSchema = z.strictObject({
  unit: z.enum(["day", "week", "month"]),
  every: z.number().int().min(1).max(365),
  /** For weekly rules: 0 is Sunday. Empty or missing means the weekday of the first due date. */
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  /** For monthly rules: the same date each month, or the same weekday (such as the second Tuesday). */
  monthly: z.enum(["date", "nth_weekday"]).optional(),
  ends: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("never") }),
    z.strictObject({
      type: z.literal("count"),
      count: z.number().int().min(1).max(1000),
    }),
    z.strictObject({ type: z.literal("date"), on: z.iso.date() }),
  ]),
});
export type Recurrence = z.infer<typeof recurrenceSchema>;

const dayMs = 86_400_000;
const parse = (date: string) => {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
};
const format = (date: Date) => date.toISOString().slice(0, 10);
const daysInMonth = (year: number, month: number) =>
  new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

/** The date of the next repeat after `from` (the date the finished task was due). */
export function nextDue(rule: Recurrence, from: string) {
  const start = parse(from);
  if (rule.unit === "day")
    return format(new Date(start.getTime() + rule.every * dayMs));

  if (rule.unit === "week") {
    const days = new Set(
      rule.weekdays?.length ? rule.weekdays : [start.getUTCDay()],
    );
    // Weeks run Monday to Sunday; "every 2 weeks" counts from the week of the finished task.
    const mondayOf = (d: Date) =>
      d.getTime() - ((d.getUTCDay() + 6) % 7) * dayMs;
    const firstWeek = mondayOf(start);
    for (let step = 1; step <= 7 * rule.every + 7; step++) {
      const candidate = new Date(start.getTime() + step * dayMs);
      const weeks = Math.round((mondayOf(candidate) - firstWeek) / (7 * dayMs));
      if (weeks % rule.every === 0 && days.has(candidate.getUTCDay()))
        return format(candidate);
    }
    throw new Error("No next date found.");
  }

  const monthIndex =
    start.getUTCFullYear() * 12 + start.getUTCMonth() + rule.every;
  const year = Math.floor(monthIndex / 12);
  const month = monthIndex % 12;
  if (rule.monthly === "nth_weekday") {
    const weekday = start.getUTCDay();
    const nth = Math.ceil(start.getUTCDate() / 7);
    const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
    let day = 1 + ((weekday - firstWeekday + 7) % 7) + (nth - 1) * 7;
    // The fifth one does not exist every month; use the last.
    while (day > daysInMonth(year, month)) day -= 7;
    return format(new Date(Date.UTC(year, month, day)));
  }
  // The 31st in a short month becomes that month's last day.
  return format(
    new Date(
      Date.UTC(
        year,
        month,
        Math.min(start.getUTCDate(), daysInMonth(year, month)),
      ),
    ),
  );
}

/** Whether another repeat is allowed after the `made`th one, falling on `next`. */
export function continues(rule: Recurrence, made: number, next: string) {
  if (rule.ends.type === "count") return made < rule.ends.count;
  if (rule.ends.type === "date") return next <= rule.ends.on;
  return true;
}
