import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";
import type { FilterNode } from "../../shared/ui/FilterBuilder";
import type { Entity } from "../fields";

export type Sort = { field: string; dir: "asc" | "desc" };
export type Archived = "exclude" | "include" | "only";

/** Everything that decides which records a list shows and how: what a saved view stores. */
export type ListConfig = {
  filter?: FilterNode;
  sort: Sort[];
  columns: string[];
  q: string;
  archived: Archived;
};

const base = (workspaceId: string) => `/api/workspaces/${workspaceId}`;
const items = <T>(schema: z.ZodType<T>) =>
  z.object({ items: z.array(schema) }).transform((value) => value.items);

const queryFieldSchema = z.object({
  key: z.string(),
  label: z.string(),
  type: z.string(),
  operators: z.array(z.string()),
  choices: z.array(z.object({ id: z.string(), label: z.string() })).nullable(),
  custom: z.boolean(),
  unit: z.literal("minor").nullable(),
  sortable: z.boolean(),
});
export type QueryField = z.infer<typeof queryFieldSchema>;

export function getQueryFields(
  workspaceId: string,
  entity: Entity,
  signal?: AbortSignal,
) {
  return apiRequest(
    `${base(workspaceId)}/query/${entity}/fields`,
    items(queryFieldSchema),
    { signal },
  );
}

export type RecordPage<T> = {
  items: T[];
  total: number;
  nextCursor: string | null;
};

export function queryRecords<T>(
  workspaceId: string,
  entity: Entity,
  config: ListConfig,
  after: string | null,
  schema: z.ZodType<T>,
  signal?: AbortSignal,
  limit = 25,
) {
  return apiRequest(
    `${base(workspaceId)}/query/${entity}`,
    z.object({
      items: z.array(schema),
      total: z.number().int().nonnegative(),
      nextCursor: z.string().nullable(),
    }),
    {
      method: "POST",
      body: {
        ...(config.filter ? { filter: config.filter } : {}),
        sort: config.sort,
        ...(config.q ? { q: config.q } : {}),
        archived: config.archived,
        ...(after ? { after } : {}),
        limit,
      },
      trustServerMessage: true,
      signal,
    },
  );
}

const viewSchema = z.object({
  id: z.uuid(),
  entity: z.string(),
  name: z.string(),
  shared: z.boolean(),
  isDefault: z.boolean(),
  version: z.number().int().positive(),
  canEdit: z.boolean(),
  config: z.object({
    filter: z.custom<FilterNode>().optional(),
    sort: z.array(
      z.object({ field: z.string(), dir: z.enum(["asc", "desc"]) }),
    ),
    columns: z.array(z.string()),
    q: z.string().optional(),
    archived: z.enum(["exclude", "include", "only"]),
  }),
});
export type SavedView = z.infer<typeof viewSchema>;

export const toConfig = (view: SavedView): ListConfig => ({
  ...(view.config.filter ? { filter: view.config.filter } : {}),
  sort: view.config.sort,
  columns: view.config.columns,
  q: view.config.q ?? "",
  archived: view.config.archived,
});

const viewBody = (config: ListConfig) => ({
  ...(config.filter ? { filter: config.filter } : {}),
  sort: config.sort,
  columns: config.columns,
  ...(config.q ? { q: config.q } : {}),
  archived: config.archived,
});

export function getViews(
  workspaceId: string,
  entity: Entity,
  signal?: AbortSignal,
) {
  return apiRequest(
    `${base(workspaceId)}/views?entity=${entity}`,
    items(viewSchema),
    { signal },
  );
}

export function createView(
  workspaceId: string,
  entity: Entity,
  input: {
    name: string;
    shared: boolean;
    isDefault: boolean;
    config: ListConfig;
  },
) {
  return apiRequest(`${base(workspaceId)}/views`, viewSchema, {
    method: "POST",
    body: { entity, ...input, config: viewBody(input.config) },
    trustServerMessage: true,
  });
}

export function updateViewConfig(
  workspaceId: string,
  view: SavedView,
  config: ListConfig,
) {
  return apiRequest(`${base(workspaceId)}/views/${view.id}`, viewSchema, {
    method: "PATCH",
    body: { config: viewBody(config), expectedVersion: view.version },
    trustServerMessage: true,
  });
}

export function deleteView(workspaceId: string, view: SavedView) {
  return apiRequest(`${base(workspaceId)}/views/${view.id}`, z.undefined(), {
    method: "DELETE",
  });
}

export type BulkAction =
  | { type: "archive" | "restore" }
  | { type: "add_tag" | "remove_tag"; tagId: string }
  | { type: "set_owner"; ownerId: string | null }
  | { type: "move_stage"; stageId: string }
  | { type: "set_field"; key: string; value: unknown };
export type BulkSelection =
  { ids: string[] } | { filter?: FilterNode; q?: string; archived: Archived };

const bulkResult = z.object({
  requested: z.number().int(),
  changed: z.number().int(),
  unchanged: z.number().int(),
  failed: z.number().int(),
  results: z.array(
    z.object({
      id: z.string(),
      ok: z.boolean(),
      changed: z.boolean().optional(),
      error: z.string().optional(),
    }),
  ),
});
export type BulkResult = z.infer<typeof bulkResult>;

export function runBulk(
  workspaceId: string,
  entity: Entity,
  selection: BulkSelection,
  action: BulkAction,
) {
  return apiRequest(`${base(workspaceId)}/bulk/${entity}`, bulkResult, {
    method: "POST",
    body: { selection, action },
    trustServerMessage: true,
  });
}
