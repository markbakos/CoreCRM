export type FilterOperator = {
  id: string;
  label: string;
  /** What the person types: nothing, one value, a from–to pair, a number of days, or several picks. */
  input: "none" | "one" | "two" | "days" | "many";
};

export type FilterField = {
  key: string;
  label: string;
  kind: "text" | "number" | "date" | "boolean" | "choice";
  operators: readonly FilterOperator[];
  choices?: readonly { id: string; label: string }[];
  hint?: string;
};

export type FilterCondition = { field: string; op: string; value?: unknown };
export type FilterGroup = { op: "and" | "or"; items: FilterNode[] };
export type FilterNode = FilterGroup | FilterCondition;

export const isGroup = (node: FilterNode): node is FilterGroup =>
  "items" in node;

const emptyText = (value: unknown) =>
  typeof value !== "string" || value.trim() === "";

function isComplete(node: FilterNode, fields: readonly FilterField[]): boolean {
  if (isGroup(node))
    return node.items.every((item) => isComplete(item, fields));
  const field = fields.find((item) => item.key === node.field);
  const operator = field?.operators.find((item) => item.id === node.op);
  if (!field || !operator) return false;
  switch (operator.input) {
    case "none":
      return true;
    case "many":
      return Array.isArray(node.value) && node.value.length > 0;
    case "two":
      return (
        Array.isArray(node.value) &&
        node.value.length === 2 &&
        node.value.every((part) =>
          field.kind === "number" ? typeof part === "number" : !emptyText(part),
        )
      );
    case "days":
      return typeof node.value === "number" && node.value >= 0;
    default:
      if (field.kind === "boolean") return typeof node.value === "boolean";
      if (field.kind === "number") return typeof node.value === "number";
      return !emptyText(node.value);
  }
}

/** True when every condition has everything its operator needs, so the filter can be applied. */
export function isFilterComplete(
  node: FilterNode | undefined,
  fields: readonly FilterField[],
) {
  return !node || isComplete(node, fields);
}

/** The number of conditions in a filter, however deeply nested. */
export function countConditions(node: FilterNode | undefined): number {
  if (!node) return 0;
  return isGroup(node)
    ? node.items.reduce((sum, item) => sum + countConditions(item), 0)
    : 1;
}

/** A starting condition for a field: its first operator with an empty value. */
export function newCondition(field: FilterField): FilterCondition {
  return { field: field.key, op: field.operators[0]!.id };
}
