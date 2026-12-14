import type { ZodType } from "zod";

// The public API is declared once, here. The bearer-key allow-list, /api/v1, the OpenAPI document and the
// assistant (MCP) tools are all generated from these entries, so they cannot drift apart.

export const resources = [
  "companies",
  "contacts",
  "deals",
  "tasks",
  "notes",
  "tags",
  "pipelines",
  "fields",
  "views",
  "activities",
  "workspace",
] as const;
export type Resource = (typeof resources)[number];
export type Scope = `${Resource}:${"read" | "write"}`;
export const allScopes: readonly Scope[] = resources.flatMap((resource) => [
  `${resource}:read` as const,
  `${resource}:write` as const,
]);
export const isScope = (value: string): value is Scope =>
  (allScopes as readonly string[]).includes(value);

export type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
/** read: changes nothing. write: creates or changes. destructive: removes or archives. */
export type Kind = "read" | "write" | "destructive";

export type PublicRoute = {
  /** Stable name, such as `deals.move`; becomes the operation id and the assistant tool name. */
  id: string;
  method: Method;
  /** The route as the server registers it, for example `/api/workspaces/:workspaceId/deals/:dealId`. */
  path: string;
  scope: Scope;
  kind: Kind;
  summary: string;
  /** Parameters in the path other than the workspace, with a plain description each. */
  params?: Record<string, string>;
  query?: ZodType;
  body?: ZodType;
  response: ZodType;
  /** 201 for creates, 204 when there is no body. */
  status?: 200 | 201 | 204;
  /** A valid request body, used in the documentation and by the contract tests. */
  example?: unknown;
  /**
   * For updates that take only the fields being changed: the route that reads the record, and how a
   * record becomes a full update body. The caller's fields are laid over it.
   */
  merge?: {
    read: string;
    fromRecord: (record: Record<string, unknown>) => Record<string, unknown>;
  };
};

const routes: PublicRoute[] = [];

/** Adds routes to the public API; checks the declaration so a mistake fails at start-up, not in production. */
export function declareRoutes(...entries: PublicRoute[]) {
  for (const entry of entries) {
    if (routes.some((r) => r.id === entry.id))
      throw new Error(`Public route ${entry.id} is declared twice.`);
    if (routes.some((r) => r.method === entry.method && r.path === entry.path))
      throw new Error(`${entry.method} ${entry.path} is declared twice.`);
    if (!isScope(entry.scope))
      throw new Error(`${entry.id} uses the unknown scope ${entry.scope}.`);
    if (!entry.path.startsWith("/api/workspaces/:workspaceId"))
      throw new Error(`${entry.id} must be inside a workspace.`);
    if ((entry.kind === "read") !== (entry.method === "GET"))
      throw new Error(`${entry.id}: only GET routes may be reads.`);
    if (entry.scope.endsWith(":read") !== (entry.kind === "read"))
      throw new Error(
        `${entry.id}: reads need a read scope, writes a write scope.`,
      );
    routes.push(entry);
  }
}

export const publicRoutes = (): readonly PublicRoute[] => routes;

/** The declaration for a route the server matched, or undefined when the route is not public. */
export const findPublicRoute = (method: string, path: string) =>
  routes.find((r) => r.method === method && r.path === path);
