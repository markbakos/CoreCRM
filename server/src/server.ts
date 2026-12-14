import "./api/routes.js";
import { isV1Request, rewriteV1 } from "./api/bearer.js";
import { registerV1 } from "./api/v1.js";
import { registerApiKeyRoutes } from "./api/keys.js";
import { registerWebhookRoutes } from "./webhooks.js";
import { registerAuditRoutes } from "./audit.js";
import { registerWhoamiRoute } from "./api/whoami.js";
import { registerMcpRoutes } from "./mcp/routes.js";
import { registerSuggestionRoutes } from "./api/suggestions.js";
import { buildOpenApi, renderDocs } from "./api/openapi.js";
import { findPublicRoute } from "./api/registry.js";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { resolve } from "node:path";
import type { Pool } from "pg";
import type { Auth } from "./auth.js";
import { registerAuthRoutes } from "./auth-routes.js";
import { describeError } from "./http-errors.js";
import { createWorkspaceAccess } from "./workspace-access.js";
import { registerRelationshipRoutes } from "./relationships.js";
import { registerPipelineRoutes } from "./pipelines.js";
import { registerCustomFieldRoutes } from "./custom-fields.js";
import { registerBulkRoutes } from "./bulk.js";
import { registerDealRoutes } from "./deals.js";
import { registerDuplicateRoutes } from "./duplicates.js";
import { registerQueryRoutes } from "./query.js";
import { registerTagRoutes } from "./tags.js";
import { registerViewRoutes } from "./views.js";
import { registerHomeRoutes } from "./home.js";
import { registerSearchRoutes } from "./search.js";
import { registerPushRoutes, queuePush } from "./push.js";
import { enableReminders } from "./reminders.js";
import { registerCalendarRoutes } from "./calendar.js";
import { registerIcsRoutes } from "./ics-feed.js";
import { registerTaskRoutes } from "./tasks.js";
import { registerWatchRoutes } from "./watches.js";
import { registerTimelineRoutes } from "./timeline.js";
import { registerWorkspaceRoutes } from "./workspace-settings.js";
import { registerWorkspaceTransferRoutes } from "./workspace-transfer.js";
import { registerInvitationRoutes, registerTeamRoutes } from "./team.js";
import { registerSetupRoutes } from "./setup.js";
import { registerHealthRoutes } from "./health.js";
import { registerImportRunRoutes } from "./import-runs.js";
import { registerImportRoutes } from "./imports.js";
import { registerJobRoutes } from "./jobs.js";
import {
  configureNotifications,
  registerNotificationRoutes,
} from "./notifications.js";
import { registerPasswordResetRoutes } from "./password-reset.js";
import {
  registerEmailStatusRoute,
  queueMail,
  registerMailRoutes,
  type MailConfig,
} from "./mail.js";

interface BuildServerOptions {
  checkDatabase: () => Promise<void>;
  staticRoot?: string;
  identity?: {
    auth: Auth;
    pool: Pool;
    origin: string;
    setupCode?: string | undefined;
  };
  /** Email: the key that protects saved passwords, and the server-wide settings from SMTP_URL if any. */
  mail?: { secret: string; server: MailConfig | null };
}

export class MissingStaticIndexError extends Error {
  constructor() {
    super("Static frontend index.html is missing or unreadable.");
  }
}

export async function buildServer({
  checkDatabase,
  staticRoot,
  identity,
  mail,
}: BuildServerOptions): Promise<FastifyInstance> {
  if (staticRoot !== undefined) {
    const indexPath = resolve(staticRoot, "index.html");
    try {
      await access(indexPath, constants.R_OK);
      if (!(await stat(indexPath)).isFile()) throw new Error();
    } catch {
      throw new MissingStaticIndexError();
    }
  }

  const app = Fastify({ logger: false, rewriteUrl: rewriteV1 });
  // The application is never meant to be shown inside another site.
  app.addHook("onRequest", async (_request, reply) => {
    reply.header("x-frame-options", "DENY");
    reply.header("content-security-policy", "frame-ancestors 'none'");
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
  });
  registerV1(app);
  // /api/v1 is the public API: only declared routes, only with an API key.
  // The description of the API is public: it holds no data.
  app.get("/api/openapi.json", async (_request, reply) =>
    reply.header("cache-control", "public, max-age=300").send(buildOpenApi()),
  );
  app.get("/api/docs", async (request, reply) =>
    reply
      .header("content-type", "text/html; charset=utf-8")
      .header("cache-control", "public, max-age=300")
      .send(renderDocs(identity?.origin ?? `http://${request.hostname}`)),
  );
  app.addHook("preHandler", async (request, reply) => {
    if (!isV1Request(request)) return;
    if (
      ["/api/openapi.json", "/api/docs"].includes(
        request.routeOptions.url ?? "",
      )
    )
      return;
    if (!findPublicRoute(request.method, request.routeOptions.url ?? ""))
      return reply.code(404).send({
        error: "NOT_FOUND",
        message: "This route is not part of the public API.",
      });
    if (!/^Bearer\s/i.test(request.headers.authorization ?? ""))
      return reply.code(401).send({
        error: "UNAUTHENTICATED",
        message: "Send your API key as: Authorization: Bearer <key>.",
      });
  });
  if (identity) {
    registerAuthRoutes(app, identity.auth, identity.pool, identity.origin);
    const access = createWorkspaceAccess(identity.auth, identity.pool);
    registerRelationshipRoutes(app, access);
    registerApiKeyRoutes(app, access);
    registerWebhookRoutes(app, access);
    registerAuditRoutes(app, access);
    registerSuggestionRoutes(app, access, identity.pool);
    registerWhoamiRoute(app, access);
    registerMcpRoutes(app, identity.pool, "1.4");
    registerWorkspaceRoutes(app, access);
    registerPipelineRoutes(app, access);
    registerCustomFieldRoutes(app, access);
    registerTagRoutes(app, access);
    registerQueryRoutes(app, access);
    registerDuplicateRoutes(app, access);
    registerBulkRoutes(app, access);
    registerWorkspaceTransferRoutes(app, access);
    registerViewRoutes(app, access);
    registerDealRoutes(app, access);
    registerTaskRoutes(app, access);
    registerWatchRoutes(app, access);
    if (mail)
      registerPushRoutes(app, identity.auth, identity.pool, mail.secret);
    registerCalendarRoutes(app, access);
    registerIcsRoutes(app, access, identity.pool, identity.origin);
    registerTimelineRoutes(app, access);
    registerHomeRoutes(app, access);
    registerSearchRoutes(app, access);
    registerImportRoutes(app, access);
    registerImportRunRoutes(app, access);
    registerJobRoutes(app, access);
    registerHealthRoutes(app, access, mail);
    enableReminders();
    configureNotifications({
      origin: identity.origin,
      queuePush: mail ? queuePush : undefined,
      queueEmail: mail
        ? (db, workspaceId, kind, message, when) =>
            queueMail(db, workspaceId, kind, message, mail, when)
        : undefined,
    });
    registerNotificationRoutes(app, access, { stream: true });
    if (mail) registerMailRoutes(app, access, mail);
    registerTeamRoutes(app, access, identity.origin, mail);
    if (mail) {
      registerEmailStatusRoute(app, identity.pool, mail);
      registerPasswordResetRoutes(app, identity.pool, identity.origin, mail);
    }
    registerInvitationRoutes(app, identity.auth, identity.pool);
    registerSetupRoutes(app, identity.pool, identity.setupCode);
  }

  app.get("/api/health/live", async (_request, reply) => {
    reply.header("cache-control", "no-store");
    return { status: "ok" };
  });

  app.get("/api/health/ready", async (_request, reply) => {
    reply.header("cache-control", "no-store");
    try {
      await checkDatabase();
      // Lets an installer script or agent confirm that setup is the only step left.
      let setup: "pending" | "complete" | undefined;
      if (identity) {
        const result = await identity.pool.query<{ open: boolean }>(
          "select not exists (select 1 from public.auth_users) as open",
        );
        setup = result.rows[0]?.open ? "pending" : "complete";
      }
      return { status: "ready", database: "connected", setup };
    } catch {
      return reply.code(503).send({
        status: "unavailable",
        database: "unavailable",
      });
    }
  });

  app.setNotFoundHandler((request, reply) => {
    if (
      request.url.split("?")[0] === "/api" ||
      request.url.startsWith("/api/")
    ) {
      return reply.code(404).send({
        statusCode: 404,
        error: "Not Found",
        message: "Route not found",
      });
    }
    return reply
      .code(404)
      .send({ statusCode: 404, error: "Not Found", message: "Not Found" });
  });
  app.setErrorHandler((error, _request, reply) => {
    const { status, body, headers } = describeError(error);
    if (headers) reply.headers(headers);
    return reply.code(status).send(body);
  });

  if (staticRoot !== undefined) {
    await app.register(fastifyStatic, { root: resolve(staticRoot) });
  }

  return app;
}
