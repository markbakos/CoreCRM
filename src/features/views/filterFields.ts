import type {
  FilterField,
  FilterOperator,
} from "../../shared/ui/FilterBuilder";
import type { QueryField } from "./api";

const labels: Record<string, string> = {
  contains: "contains",
  not_contains: "does not contain",
  is: "is",
  is_not: "is not",
  starts_with: "starts with",
  is_empty: "is empty",
  is_not_empty: "is not empty",
  eq: "equals",
  neq: "does not equal",
  gt: "is more than",
  gte: "is at least",
  lt: "is less than",
  lte: "is at most",
  between: "is between",
  on: "is on",
  before: "is before",
  after: "is after",
  in_last_days: "in the last … days",
  in_next_days: "in the next … days",
  is_any_of: "is any of",
  has_any: "has any of",
  has_all: "has all of",
  has_none: "has none of",
};

function operator(id: string): FilterOperator {
  const input =
    id === "is_empty" || id === "is_not_empty"
      ? "none"
      : id === "between"
        ? "two"
        : id === "in_last_days" || id === "in_next_days"
          ? "days"
          : id === "is_any_of" || id.startsWith("has_")
            ? "many"
            : "one";
  return { id, label: labels[id] ?? id, input };
}

const taskStates = [
  { id: "overdue", label: "Overdue" },
  { id: "today", label: "Due today" },
  { id: "upcoming", label: "Upcoming" },
  { id: "later", label: "Later" },
  { id: "none", label: "No next step" },
];

type Lookups = {
  members: readonly { userId: string; name: string }[];
  tags: readonly { id: string; name: string }[];
  /** Related records the caller can list, by field key (for example the stages of a pipeline). */
  refs?: Readonly<Record<string, readonly { id: string; label: string }[]>>;
};

/** Turns what the server says a list can filter by into what the filter builder edits. */
export function toFilterFields(
  fields: readonly QueryField[],
  { members, tags, refs = {} }: Lookups,
): FilterField[] {
  const result: FilterField[] = [];
  for (const field of fields) {
    // A related record is picked by id; only those the caller can list are offered.
    if (field.type === "ref" && !refs[field.key]) continue;
    const operators = field.operators.map(operator);
    const hint =
      field.unit === "minor"
        ? "In the smallest currency unit, such as cents."
        : undefined;
    const base = { key: field.key, label: field.label, operators, hint };
    switch (field.type) {
      case "number":
        result.push({ ...base, kind: "number" });
        break;
      case "date":
        result.push({ ...base, kind: "date" });
        break;
      case "checkbox":
        result.push({ ...base, kind: "boolean" });
        break;
      case "choice":
      case "multichoice":
        result.push({ ...base, kind: "choice", choices: field.choices ?? [] });
        break;
      case "user":
        result.push({
          ...base,
          kind: "choice",
          choices: [
            { id: "me", label: "Me" },
            ...members.map((m) => ({ id: m.userId, label: m.name })),
          ],
        });
        break;
      case "tags":
        result.push({
          ...base,
          kind: "choice",
          choices: tags.map((t) => ({ id: t.id, label: t.name })),
        });
        break;
      case "ref":
        result.push({
          ...base,
          kind: "choice",
          choices: refs[field.key] ?? [],
        });
        break;
      case "taskstate":
        result.push({ ...base, kind: "choice", choices: taskStates });
        break;
      default:
        result.push({ ...base, kind: "text" });
    }
  }
  return result;
}
