// What a key can be allowed to do, as the server names it (`companies:read`). Choosing is by kind of record.
export const editableResources = [
  { id: "companies", label: "Companies" },
  { id: "contacts", label: "Contacts" },
  { id: "deals", label: "Deals" },
  { id: "tasks", label: "Tasks" },
  { id: "notes", label: "Notes" },
  { id: "tags", label: "Tags" },
] as const;
// Reference data a key can only read.
const readOnlyResources = ["pipelines", "fields", "views", "activities"];

export type AccessPreset = "read" | "write" | "custom";

export function scopesFor(
  preset: "read" | "write",
  includeReference = true,
): string[] {
  const kinds = preset === "write" ? ["read", "write"] : ["read"];
  return [
    ...editableResources.flatMap((r) => kinds.map((k) => `${r.id}:${k}`)),
    ...(includeReference ? readOnlyResources.map((r) => `${r}:read`) : []),
  ];
}

/** Cells of the custom grid (`companies:read`) written the way the server wants them, plus reference data when asked. */
export function scopesFromGrid(
  cells: ReadonlySet<string>,
  includeReference: boolean,
): string[] {
  return [
    ...cells,
    ...(includeReference ? readOnlyResources.map((r) => `${r}:read`) : []),
  ];
}

/** A short description of what a key can do. */
export function describeAccess(scopes: readonly string[]): string {
  const writes = scopes.some((scope) => scope.endsWith(":write"));
  const kinds = new Set(scopes.map((scope) => scope.split(":")[0]));
  return `${writes ? "Read and write" : "Read only"}, ${kinds.size} kinds of data`;
}
