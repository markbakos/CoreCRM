import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { resolve } from "node:path";
import type { Pool } from "pg";
import type { Auth } from "./auth.js";
import { registerAuthRoutes } from "./auth-routes.js";
import { ApiError } from "./http-errors.js";
import { ZodError } from "zod";
import { createWorkspaceAccess } from "./workspace-access.js";
import { registerRelationshipRoutes } from "./relationships.js";
import { registerPipelineRoutes } from "./pipelines.js";
import { registerDealRoutes } from "./deals.js";
import { registerWorkspaceRoutes } from "./workspace-settings.js";
import { registerInvitationRoutes, registerTeamRoutes } from "./team.js";
import { registerSetupRoutes } from "./setup.js";
import { registerImportRoutes } from "./imports.js";

export interface BuildServerOptions {
  checkDatabase: () => Promise<void>;
  staticRoot?: string;
  identity?: {
    auth: Auth;
    pool: Pool;
    origin: string;
    setupCode?: string | undefined;
  };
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

  const app = Fastify({ logger: false });
  if (identity) {
    registerAuthRoutes(app, identity.auth, identity.pool, identity.origin);
    const access = createWorkspaceAccess(identity.auth, identity.pool);
    registerRelationshipRoutes(app, access);
    registerWorkspaceRoutes(app, access);
    registerPipelineRoutes(app, access);
    registerDealRoutes(app, access);
    registerImportRoutes(app, access);
    registerTeamRoutes(app, access, identity.origin);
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
    if (error instanceof ApiError)
      return reply
        .code(error.statusCode)
        .send({ error: error.code, message: error.message });
    if (error instanceof ZodError)
      return reply.code(400).send({
        error: "VALIDATION",
        message: "Check the record fields and filters.",
      });
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? error.code
        : undefined;
    if (["23001", "23505", "40001", "40P01"].includes(String(code)))
      return reply.code(409).send({
        error: "CONFLICT",
        message: "This record changed. Reload it before trying again.",
      });
    if (["23503", "23514"].includes(String(code)))
      return reply.code(400).send({
        error: "VALIDATION",
        message: "Check the record fields and linked records.",
      });
    if (
      code === "FST_ERR_CTP_INVALID_JSON_BODY" ||
      code === "FST_ERR_CTP_EMPTY_JSON_BODY"
    )
      return reply
        .code(400)
        .send({ error: "VALIDATION", message: "Send a valid JSON request." });
    if (code === "FST_ERR_CTP_BODY_TOO_LARGE")
      return reply
        .code(413)
        .send({ error: "VALIDATION", message: "The request is too large." });
    return reply.code(500).send({
      statusCode: 500,
      error: "Internal Server Error",
      message: "Internal Server Error",
    });
  });

  if (staticRoot !== undefined) {
    await app.register(fastifyStatic, { root: resolve(staticRoot) });
  }

  return app;
}
