import type { KeyboardEvent, ReactNode } from "react";
import {
  addDays,
  addMonths,
  monthOf,
  monthWeeks,
  weekdayNames,
} from "../lib/calendarDates";
import "./calendar-grid.css";

type CalendarGridProps = {
  /** Names the grid, for example "December 2026". */
  label: string;
  /** The chosen day (YYYY-MM-DD). Its month is the one shown. */
  selected: string;
  today: string;
  onSelect: (date: string) => void;
  weekStartsOn?: 0 | 1;
  /** What a day shows besides its number. Keep it to short plain text; details belong beside the grid. */
  renderDay?: (date: string) => ReactNode;
};

const moves: Record<string, (date: string) => string> = {
  ArrowLeft: (date) => addDays(date, -1),
  ArrowRight: (date) => addDays(date, 1),
  ArrowUp: (date) => addDays(date, -7),
  ArrowDown: (date) => addDays(date, 7),
  PageUp: (date) => addMonths(date, -1),
  PageDown: (date) => addMonths(date, 1),
};

/** A month of days with one tab stop: arrows move by day and week, Page Up and Down by month, Home and End to the ends of the week. */
export function CalendarGrid({
  label,
  selected,
  today,
  onSelect,
  weekStartsOn = 1,
  renderDay,
}: CalendarGridProps) {
  const weeks = monthWeeks(selected, weekStartsOn);
  const names = weekdayNames(weekStartsOn);

  function handleKeyDown(event: KeyboardEvent<HTMLTableElement>) {
    const week = weeks.find((days) => days.includes(selected));
    const move =
      moves[event.key] ??
      (event.key === "Home" && week ? () => week[0]! : undefined) ??
      (event.key === "End" && week ? () => week[6]! : undefined);
    if (!move) return;
    event.preventDefault();
    const table = event.currentTarget;
    const next = move(selected);
    onSelect(next);
    // The grid may show a different month now, so focus follows once it has drawn.
    requestAnimationFrame(() =>
      table
        .querySelector<HTMLButtonElement>(`button[data-date="${next}"]`)
        ?.focus(),
    );
  }

  return (
    <table
      className="ui-calendar-grid"
      role="grid"
      aria-label={label}
      onKeyDown={handleKeyDown}
    >
      <thead>
        <tr>
          {names.map((name) => (
            <th key={name} scope="col">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week) => (
          <tr key={week[0]}>
            {week.map((date) => (
              <td
                key={date}
                role="gridcell"
                aria-selected={date === selected}
                className={
                  monthOf(date) === monthOf(selected) ? undefined : "is-outside"
                }
              >
                <button
                  type="button"
                  data-date={date}
                  tabIndex={date === selected ? 0 : -1}
                  aria-current={date === today ? "date" : undefined}
                  aria-label={new Intl.DateTimeFormat(undefined, {
                    dateStyle: "full",
                    timeZone: "UTC",
                  }).format(new Date(`${date}T00:00:00Z`))}
                  onClick={() => onSelect(date)}
                >
                  <span className="ui-calendar-day">
                    {Number(date.slice(8))}
                  </span>
                  {renderDay?.(date)}
                </button>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
