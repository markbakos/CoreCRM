import { formatMoney, minorDigits } from "../../shared/lib/money";
import type { CustomField } from "./model";

export type FieldContext = {
  members: readonly { userId: string; name: string }[];
};

const isMoney = (
  value: unknown,
): value is { amountMinor: number; currency: string } =>
  typeof value === "object" &&
  value !== null &&
  "amountMinor" in value &&
  "currency" in value;

/** The text a person reads for a stored value; an empty string when there is nothing to show. */
export function formatCustomValue(
  field: CustomField,
  value: unknown,
  { members }: FieldContext,
): string {
  if (value === null || value === undefined || value === "") return "";
  const choice = (id: unknown) =>
    field.options.choices?.find((item) => item.id === id)?.label ?? String(id);
  switch (field.type) {
    case "checkbox":
      return value === true ? "Yes" : "No";
    case "choice":
      return choice(value);
    case "multichoice":
      return Array.isArray(value) ? value.map(choice).join(", ") : "";
    case "money":
      return isMoney(value)
        ? formatMoney(value.amountMinor, value.currency)
        : "";
    case "number":
      return typeof value === "number"
        ? new Intl.NumberFormat(undefined, {
            maximumFractionDigits: field.options.decimals ?? 6,
          }).format(value)
        : "";
    case "date":
      return typeof value === "string"
        ? new Intl.DateTimeFormat(undefined, {
            dateStyle: "medium",
            timeZone: "UTC",
          }).format(new Date(`${value}T00:00:00Z`))
        : "";
    case "user":
      return (
        members.find((member) => member.userId === value)?.name ??
        "Former member"
      );
    default:
      return String(value);
  }
}

/** The text a money input shows: the amount in major units. */
export function moneyToText(value: unknown) {
  return isMoney(value)
    ? String(value.amountMinor / 10 ** minorDigits(value.currency))
    : "";
}
