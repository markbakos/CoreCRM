// Calendar dates are plain "YYYY-MM-DD" text, never time-zone shifted instants, so a day never moves.

const parse = (date: string) => {
  const [year, month, day] = date.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  return new Date(Date.UTC(year, month - 1, day));
};
const format = (date: Date) => date.toISOString().slice(0, 10);

export const addDays = (date: string, days: number) => {
  const next = parse(date);
  next.setUTCDate(next.getUTCDate() + days);
  return format(next);
};

/** The same day number in another month, or that month's last day when it has none. */
export function addMonths(date: string, months: number) {
  const start = parse(date);
  const target = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, 1),
  );
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(start.getUTCDate(), last));
  return format(target);
}

export const monthOf = (date: string) => date.slice(0, 7);

/** The weeks that show a month, as dates: complete weeks from the one holding the 1st to the one holding the last day. */
export function monthWeeks(date: string, weekStartsOn: 0 | 1 = 1) {
  const first = `${monthOf(date)}-01`;
  const lead = (parse(first).getUTCDay() - weekStartsOn + 7) % 7;
  const start = addDays(first, -lead);
  const last = addDays(addMonths(first, 1), -1);
  const weeks: string[][] = [];
  for (let week = start; week <= last; week = addDays(week, 7))
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(week, i)));
  return weeks;
}

export function weekdayNames(weekStartsOn: 0 | 1 = 1, locale?: string) {
  // 2023-01-01 was a Sunday.
  return Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(locale, {
      weekday: "short",
      timeZone: "UTC",
    }).format(parse(addDays("2023-01-01", (weekStartsOn + i) % 7))),
  );
}

export const todayText = (now = new Date()) =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
