import { fileURLToPath, pathToFileURL } from "node:url";
import { Pool } from "pg";
import type { FastifyInstance } from "fastify";
import { buildServer, MissingStaticIndexError } from "./server.js";
import { createAuth } from "./auth.js";
import { importRunHandler } from "./import-runs.js";
import { pushJobHandler, webPushSender } from "./push.js";
import { createJobWorker } from "./jobs.js";
import { webhookDeliveryHandler } from "./webhooks.js";
import { taskReminderHandler } from "./reminders.js";
import {
  consistencyHandler,
  digestHandler,
  maintenanceHandler,
  schedules,
  stalledDealsHandler,
} from "./scheduled.js";
import { mailJobHandler, readServerMail } from "./mail.js";

import {
  BootstrapError,
  bootstrapDatabase,
  deriveSetupCode,
  runtimeUrlFor,
} from "./bootstrap.js";

const shutdownTimeoutMs = 10_000;

class SafeStartupError extends Error {}

function readConfig() {
  const adminUrl = process.env.DATABASE_ADMIN_URL || undefined;
  const connectionString = process.env.DATABASE_URL || adminUrl;
  if (!connectionString) {
    throw new SafeStartupError(
      "Set DATABASE_ADMIN_URL (recommended) or DATABASE_URL to a PostgreSQL connection URL.",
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

  let serverMail;
  try {
    serverMail = readServerMail(process.env);
  } catch (error) {
    throw new SafeStartupError((error as Error).message);
  }

  const portText = process.env.PORT ?? "3000";
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new SafeStartupError("PORT must be an integer from 1 to 65535.");
  }

  // Hosting platforms announce their public address; a custom domain is set with APP_ORIGIN.
  const railwayDomain = process.env.RAILWAY_PUBLIC_DOMAIN;
  const origin =
    process.env.APP_ORIGIN ||
    process.env.RENDER_EXTERNAL_URL ||
    (railwayDomain ? `https://${railwayDomain}` : undefined);
  const secret = process.env.AUTH_SECRET;
  if (!origin || !secret)
    throw new SafeStartupError(
      "Set APP_ORIGIN (the public address) and AUTH_SECRET (a long random value). Run npm run setup:local for a local installation.",
    );
  return {
    connectionString,
    adminUrl,
    origin,
    secret,
    mail: serverMail,
    setupCode: process.env.SETUP_CODE || deriveSetupCode(secret),
    host: process.env.HOST ?? "127.0.0.1",
    port,
  };
}

async function start(): Promise<void> {
  const config = readConfig();
  if (config.adminUrl) {
    const { created } = await bootstrapDatabase(
      config.adminUrl,
      config.secret,
      new URL("../schema.sql", import.meta.url),
    );
    if (created) console.log("Prepared a new empty database.");
  }
  const pool = new Pool({
    connectionString: config.adminUrl
      ? runtimeUrlFor(config.adminUrl, config.secret)
      : config.connectionString,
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
    const auth = createAuth({
      pool,
      origin: config.origin,
      secret: config.secret,
    });
    app = await buildServer({
      identity: {
        auth,
        pool,
        origin: config.origin,
        setupCode: config.setupCode,
      },
      mail: { secret: config.secret, server: config.mail },
      checkDatabase: async () => {
        const result = await pool.query<{ ready: boolean }>(
          "SELECT count(*) = 13 AS ready FROM pg_catalog.pg_tables WHERE schemaname = 'public' AND tablename = ANY($1::text[]) AND (SELECT count(*) = 4 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY(ARRAY['companies', 'contacts', 'deals', 'pipelines']) AND column_name = 'version')",
          [
            [
              "workspaces",
              "companies",
              "contacts",
              "deals",
              "pipelines",
              "pipeline_stages",
              "workspace_invitations",
              "auth_users",
              "auth_sessions",
              "auth_accounts",
              "auth_verifications",
              "auth_rate_limits",
              "workspace_members",
            ],
          ],
        );
        if (result.rows[0]?.ready !== true) {
          throw new Error("Required database tables are unavailable.");
        }
      },
      staticRoot: fileURLToPath(new URL("../../dist", import.meta.url)),
    });
    await app.listen({ host: config.host, port: config.port });
    const open = await pool.query<{ open: boolean }>(
      "select not exists (select 1 from public.auth_users) as open",
    );
    console.log(`CoreCRM is running at ${config.origin}`);
    if (open.rows[0]?.open)
      console.log(
        `Open that address to finish setup. Setup code: ${config.setupCode}`,
      );
  } catch (error) {
    await app?.close().catch(() => undefined);
    await pool.end().catch(() => undefined);
    throw new SafeStartupError(
      error instanceof BootstrapError
        ? error.message
        : error instanceof MissingStaticIndexError
          ? "Frontend build is missing. Run `npm run build` before starting the server."
          : "Server startup failed. Check database connectivity and HOST/PORT configuration.",
    );
  }

  const worker = createJobWorker({
    pool,
    schedules,
    handlers: {
      "import.run": importRunHandler(pool),
      "push.send": pushJobHandler(
        pool,
        webPushSender(pool, config.secret, config.origin),
      ),
      "webhook.deliver": webhookDeliveryHandler(pool),
      "task.remind": taskReminderHandler(pool),
      "deals.stalled": stalledDealsHandler(pool),
      "digest.send": digestHandler(pool),
      "maintenance.clean": maintenanceHandler(pool),
      "health.consistency": consistencyHandler(pool),
      "mail.send": mailJobHandler(pool, {
        secret: config.secret,
        server: config.mail,
      }),
    },
  });
  worker.start();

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
        await worker.stop();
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
      error instanceof SafeStartupError || error instanceof BootstrapError
        ? error.message
        : "Server startup failed. Check DATABASE_URL, database connectivity, HOST, and PORT.",
    );
    process.exitCode = 1;
  });
}
