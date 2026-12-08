import { fileURLToPath, pathToFileURL } from "node:url";
import { Pool } from "pg";
import type { FastifyInstance } from "fastify";
import { buildServer, MissingStaticIndexError } from "./server.js";

const shutdownTimeoutMs = 10_000;

class SafeStartupError extends Error {}

function readConfig() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new SafeStartupError(
      "Set DATABASE_URL to a valid PostgreSQL connection URL.",
    );
  }

  try {
    const url = new URL(connectionString);
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      !url.hostname ||
      url.pathname.length < 2
    ) {
      throw new Error();
    }
  } catch {
    throw new SafeStartupError(
      "DATABASE_URL must be a valid PostgreSQL connection URL.",
    );
  }

  const portText = process.env.PORT ?? "3000";
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new SafeStartupError("PORT must be an integer from 1 to 65535.");
  }

  return { connectionString, host: process.env.HOST ?? "127.0.0.1", port };
}

async function start(): Promise<void> {
  const config = readConfig();
  const pool = new Pool({
    connectionString: config.connectionString,
    max: 5,
    connectionTimeoutMillis: 3000,
    statement_timeout: 3000,
    query_timeout: 3000,
  });
  pool.on("error", () => {
    console.error("An idle database connection failed.");
  });

  let app: FastifyInstance | undefined;
  try {
    app = await buildServer({
      checkDatabase: async () => {
        const result = await pool.query<{ ready: boolean }>(
          "SELECT count(*) = 4 AS ready FROM pg_catalog.pg_tables WHERE schemaname = 'public' AND tablename = ANY($1::text[])",
          [["workspaces", "companies", "contacts", "deals"]],
        );
        if (result.rows[0]?.ready !== true) {
          throw new Error("Required database tables are unavailable.");
        }
      },
      staticRoot: fileURLToPath(new URL("../../dist", import.meta.url)),
    });
    await app.listen({ host: config.host, port: config.port });
  } catch (error) {
    await app?.close().catch(() => undefined);
    await pool.end().catch(() => undefined);
    throw new SafeStartupError(
      error instanceof MissingStaticIndexError
        ? "Frontend build is missing. Run `npm run build` before starting the server."
        : "Server startup failed. Check database connectivity and HOST/PORT configuration.",
    );
  }

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;

    const timeout = setTimeout(() => {
      console.error("Graceful shutdown timed out.");
      process.exit(1);
    }, shutdownTimeoutMs);
    timeout.unref();

    void (async () => {
      try {
        await app.close();
        await pool.end();
        clearTimeout(timeout);
      } catch {
        console.error(`Graceful shutdown failed after ${signal}.`);
        process.exitCode = 1;
        clearTimeout(timeout);
      }
    })();
  };

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  void start().catch((error: unknown) => {
    console.error(
      error instanceof SafeStartupError
        ? error.message
        : "Server startup failed. Check DATABASE_URL, database connectivity, HOST, and PORT.",
    );
    process.exitCode = 1;
  });
}
