import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import { resolve } from "node:path";

export interface BuildServerOptions {
  checkDatabase: () => Promise<void>;
  staticRoot?: string;
}

export class MissingStaticIndexError extends Error {
  constructor() {
    super("Static frontend index.html is missing or unreadable.");
  }
}

export async function buildServer({
  checkDatabase,
  staticRoot,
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

  app.get("/api/health/live", async (_request, reply) => {
    reply.header("cache-control", "no-store");
    return { status: "ok" };
  });

  app.get("/api/health/ready", async (_request, reply) => {
    reply.header("cache-control", "no-store");
    try {
      await checkDatabase();
      return { status: "ready", database: "connected" };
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
  app.setErrorHandler((_error, _request, reply) => {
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
