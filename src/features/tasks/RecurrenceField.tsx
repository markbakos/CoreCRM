import { CheckboxGroup } from "../../shared/ui/CheckboxGroup";
import { FormField, FormPair } from "../../shared/ui/FormField";
import { CheckboxField } from "../../shared/ui/ToolbarFields";
import type { Recurrence } from "./model";

type Ends = Recurrence["ends"];
type Unit = Recurrence["unit"] | "";

const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// Weeks read Monday first.
const weekdayOrder = [1, 2, 3, 4, 5, 6, 0];

type RecurrenceFieldProps = {
  value: Recurrence | null;
  /** The repeat rule counts from the due date, so it is only offered when there is one. */
  isEnabled: boolean;
  isDisabled: boolean;
  onChange: (value: Recurrence | null) => void;
};

/** Edits how a task repeats: every N days, weeks or months, and when it stops. */
export function RecurrenceField({
  value,
  isEnabled,
  isDisabled,
  onChange,
}: RecurrenceFieldProps) {
  const change = (patch: Partial<Recurrence>) =>
    value && onChange({ ...value, ...patch });
  const unit: Unit = value?.unit ?? "";
  return (
    <>
      <FormField
        label="Repeats"
        hint={
          isEnabled
            ? "When you finish it, the next one is made for the next date."
            : "Set a due date to make it repeat."
        }
      >
        <select
          name="repeat"
          disabled={isDisabled || !isEnabled}
          value={unit}
          onChange={(event) => {
            const next = event.target.value as Unit;
            if (!next) return onChange(null);
            onChange({
              unit: next,
              every: value?.every ?? 1,
              ends: value?.ends ?? { type: "never" },
              ...(next === "week" ? { weekdays: [] } : {}),
              ...(next === "month" ? { monthly: "date" as const } : {}),
            });
          }}
        >
          <option value="">Does not repeat</option>
          <option value="day">Every day</option>
          <option value="week">Every week</option>
          <option value="month">Every month</option>
        </select>
      </FormField>
      {value && (
        <>
          <FormPair>
            <FormField
              label={`Every how many ${value.unit}s`}
              hint="1 means every one."
            >
              <input
                type="number"
                name="every"
                min={1}
                max={365}
                required
                disabled={isDisabled}
                value={value.every}
                onChange={(event) =>
                  change({
                    every: Math.min(
                      365,
                      Math.max(1, Math.trunc(Number(event.target.value)) || 1),
                    ),
                  })
                }
              />
            </FormField>
            {value.unit === "month" && (
              <FormField label="Same day each month">
                <select
                  name="monthly"
                  disabled={isDisabled}
                  value={value.monthly ?? "date"}
                  onChange={(event) =>
                    change({
                      monthly: event.target.value as "date" | "nth_weekday",
                    })
                  }
                >
                  <option value="date">By date (such as the 15th)</option>
                  <option value="nth_weekday">
                    By weekday (such as the second Tuesday)
                  </option>
                </select>
              </FormField>
            )}
          </FormPair>
          {value.unit === "week" && (
            <CheckboxGroup legend="On these days (none means the due date's day)">
              {weekdayOrder.map((day) => (
                <CheckboxField
                  key={day}
                  label={weekdayNames[day]!}
                  disabled={isDisabled}
                  checked={value.weekdays?.includes(day) ?? false}
                  onChange={(event) =>
                    change({
                      weekdays: event.target.checked
                        ? [...(value.weekdays ?? []), day]
                        : (value.weekdays ?? []).filter((d) => d !== day),
                    })
                  }
                />
              ))}
            </CheckboxGroup>
          )}
          <FormPair>
            <FormField label="Stops">
              <select
                name="ends"
                disabled={isDisabled}
                value={value.ends.type}
                onChange={(event) =>
                  change({
                    ends: defaultEnds(event.target.value as Ends["type"]),
                  })
                }
              >
                <option value="never">Never</option>
                <option value="count">After a set count</option>
                <option value="date">On a date</option>
              </select>
            </FormField>
            {value.ends.type === "count" && (
              <FormField label="Number of times">
                <input
                  type="number"
                  name="endsCount"
                  min={1}
                  max={1000}
                  required
                  disabled={isDisabled}
                  value={value.ends.count}
                  onChange={(event) =>
                    change({
                      ends: {
                        type: "count",
                        count: Math.min(
                          1000,
                          Math.max(
                            1,
                            Math.trunc(Number(event.target.value)) || 1,
                          ),
                        ),
                      },
                    })
                  }
                />
              </FormField>
            )}
            {value.ends.type === "date" && (
              <FormField label="Last date">
                <input
                  type="date"
                  name="endsOn"
                  required
                  disabled={isDisabled}
                  value={value.ends.on}
                  onChange={(event) =>
                    change({ ends: { type: "date", on: event.target.value } })
                  }
                />
              </FormField>
            )}
          </FormPair>
        </>
      )}
    </>
  );
}

function defaultEnds(type: Ends["type"]): Ends {
  if (type === "count") return { type, count: 5 };
  if (type === "date") return { type, on: "" };
  return { type };
}
