import type { Suggestion } from "./api";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "expectedVersion" → "Expected version". */
export const fieldLabel = (field: string) =>
  field
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (letter) => letter.toUpperCase());

/** A value as a person reads it: names for ids, "Nothing" for empty, plain text for the rest. */
export function showValue(value: unknown, names: Suggestion["names"]): string {
  if (value === null || value === undefined || value === "") return "Nothing";
  if (typeof value === "string")
    return uuid.test(value) ? (names[value] ?? "Another record") : value;
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  if (Array.isArray(value))
    return value.length
      ? value.map((item) => showValue(item, names)).join(", ")
      : "Nothing";
  return JSON.stringify(value);
}

export type Change = {
  field: string;
  label: string;
  before: string | null;
  after: string;
};

/** The fields a suggestion would set, each with what it holds now when that is known. */
export function changesOf(suggestion: Suggestion): Change[] {
  return Object.entries(suggestion.body ?? {})
    .filter(([field]) => field !== "expectedVersion")
    .map(([field, value]) => ({
      field,
      label: fieldLabel(field),
      before: suggestion.current
        ? showValue(suggestion.current[field], suggestion.names)
        : null,
      after: showValue(value, suggestion.names),
    }));
}
