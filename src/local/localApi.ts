import type { PGlite, Transaction } from "@electric-sql/pglite";
import type { PoolClient } from "pg";
import { z } from "zod";
import { ApiError } from "../../server/src/http-errors";
import { registerCustomFieldRoutes } from "../../server/src/custom-fields";
import { registerBulkRoutes } from "../../server/src/bulk";
import { registerDealRoutes } from "../../server/src/deals";
import { registerDuplicateRoutes } from "../../server/src/duplicates";
import { registerQueryRoutes } from "../../server/src/query";
import { registerTagRoutes } from "../../server/src/tags";
import { registerViewRoutes } from "../../server/src/views";
import { registerHomeRoutes } from "../../server/src/home";
import { registerImportRoutes } from "../../server/src/imports";
import { registerNotificationRoutes } from "../../server/src/notifications";
import {
  pipelineTemplateIds,
  pipelineTemplates,
} from "../../server/src/pipeline-defaults";
import { registerPipelineRoutes } from "../../server/src/pipelines";
import { registerRelationshipRoutes } from "../../server/src/relationships";
import { registerSearchRoutes } from "../../server/src/search";
import { registerCalendarRoutes } from "../../server/src/calendar";
import { registerTaskRoutes } from "../../server/src/tasks";
import { registerWatchRoutes } from "../../server/src/watches";
import { registerTimelineRoutes } from "../../server/src/timeline";
import type { WorkspaceAccess, WorkspaceRole } from "../../server/src/roles";
import { registerWorkspaceRoutes } from "../../server/src/workspace-settings";
import { registerWorkspaceTransferRoutes } from "../../server/src/workspace-transfer";
import { currencyCode } from "../../server/src/currency";
import { LocalApp } from "./router";

// Gives the server's SQL the small slice of the pg client it uses.
function asClient(tx: Pick<Transaction, "query">): PoolClient {
  return {
    async query(text: string, values?: unknown[]) {
      const result = await tx.query(text, values);
      const rows = result.rows as unknown[];
      return {
        rows,
        rowCount: rows.length > 0 ? rows.length : (result.affectedRows ?? 0),
      };
    },
  } as unknown as PoolClient;
}

const setupSchema = z.object({
  workspace: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(100),
  currency: currencyCode,
  template: z.enum(pipelineTemplateIds),
  timeZone: z.string().max(64).optional(),
});

const localUser = {
  id: "local-user",
  email: "you@this-browser.invalid",
};

// Runs the same route code as the server, against the browser's own database.
export function createLocalApi(db: PGlite) {
  const app = new LocalApp();

  const access: WorkspaceAccess = async (_request, workspaceId, work) => {
    if (!z.uuid().safeParse(workspaceId).success)
      throw new ApiError(404, "NOT_FOUND", "Workspace not found.");
    return db.transaction(async (tx) => {
      const client = asClient(tx);
      const membership = await client.query(
        "select role from public.workspace_members where workspace_id = $1 and user_id = $2",
        [workspaceId, localUser.id],
      );
      const role = (membership.rows[0] as { role: WorkspaceRole } | undefined)
        ?.role;
      if (!role) throw new ApiError(404, "NOT_FOUND", "Workspace not found.");
      return work(client, { userId: localUser.id, role });
    });
  };

  const fastify = app.asFastify();
  registerRelationshipRoutes(fastify, access);
  registerWorkspaceRoutes(fastify, access);
  registerPipelineRoutes(fastify, access);
  registerCustomFieldRoutes(fastify, access);
  registerTagRoutes(fastify, access);
  registerQueryRoutes(fastify, access);
  registerDuplicateRoutes(fastify, access);
  registerBulkRoutes(fastify, access);
  registerWorkspaceTransferRoutes(fastify, access);
  registerViewRoutes(fastify, access);
  registerDealRoutes(fastify, access);
  registerTaskRoutes(fastify, access);
  registerWatchRoutes(fastify, access);
  registerCalendarRoutes(fastify, access);
  registerTimelineRoutes(fastify, access);
  registerHomeRoutes(fastify, access);
  registerNotificationRoutes(fastify, access, { stream: false });
  registerSearchRoutes(fastify, access);
  registerImportRoutes(fastify, access);

  const hasOwner = async () =>
    ((await db.query("select 1 from public.auth_users limit 1")).rows.length ??
      0) > 0;

  app.get("/api/health/ready", async () => ({
    status: "ready",
    database: "browser",
    setup: (await hasOwner()) ? "complete" : "pending",
  }));
  app.get("/api/setup/status", async () => ({
    needsSetup: !(await hasOwner()),
    requiresSetupCode: false,
  }));
  app.post("/api/setup", async (request, reply) => {
    const input = setupSchema.parse(request.body);
    const template = pipelineTemplates[input.template];
    const result = await db.transaction((tx) =>
      tx.query<{ id: string }>(
        "select public.setup_first_owner($1, $2, $3, $4, $5, $6, $7, $8::jsonb) as id",
        [
          localUser.id,
          input.name,
          localUser.email,
          "not-a-password",
          input.workspace,
          input.currency,
          template.name,
          JSON.stringify(template.stages),
        ],
      ),
    );
    if (input.timeZone)
      await db.query(
        `update public.workspaces set time_zone = $2
         where id = $1 and exists (select 1 from pg_catalog.pg_timezone_names where name = $2)`,
        [result.rows[0]?.id, input.timeZone],
      );
    return reply.code(201).send({ workspaceId: result.rows[0]?.id });
  });
  // There are no accounts in this mode: whoever has the browser has the data.
  app.post("/api/auth/sign-in/email", async () => ({
    user: { id: localUser.id, name: "You", email: localUser.email },
  }));
  app.post("/api/auth/sign-out", async () => ({ success: true }));
  app.get("/api/session", async () => {
    const user = await db.query<{ id: string; name: string; email: string }>(
      "select id, name, email from public.auth_users where id = $1",
      [localUser.id],
    );
    if (!user.rows[0])
      throw new ApiError(401, "UNAUTHENTICATED", "Sign in to continue.");
    const workspaces = await db.query<{
      id: string;
      name: string;
      role: string;
    }>(
      `select w.id, w.name, m.role from public.workspace_members m
       join public.workspaces w on w.id = m.workspace_id where m.user_id = $1
       order by lower(w.name), w.id`,
      [localUser.id],
    );
    return { user: user.rows[0], workspaces: workspaces.rows };
  });

  return app;
}

// Answers the application's own /api requests from the browser database instead of the network.
export function installLocalApi(app: LocalApp) {
  const network = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
      window.location.href,
    );
    if (
      url.origin !== window.location.origin ||
      !url.pathname.startsWith("/api/")
    )
      return network(input, init);
    const method = (
      init?.method ?? (input instanceof Request ? input.method : "GET")
    ).toUpperCase();
    const text = typeof init?.body === "string" ? init.body : "";
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      return new Response(
        JSON.stringify({
          error: "VALIDATION",
          message: "Send a valid JSON request.",
        }),
        { status: 400, headers: { "content-type": "application/json" } },
      );
    }
    return app.handle(method, url, body);
  };
}
