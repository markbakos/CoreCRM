import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Pool, type PoolClient } from "pg";
import {
  baselineVersion,
  latestVersion,
  parseMigrations,
  pendingMigrations,
} from "./migrations.js";

const bootstrapLock = 19401730;
const runtimeLogin = "corecrm_app";

export class BootstrapError extends Error {}

// The restricted login's password is derived from AUTH_SECRET, so a deployment
// needs one secret, and the login cannot be used without the application's secret.
function deriveRuntimePassword(secret: string) {
  return createHmac("sha256", secret)
    .update("corecrm-runtime-login")
    .digest("hex");
}

// A short code that guards first-run setup until an owner exists. Stable for a
// given AUTH_SECRET, so it can be shown again in the logs after a restart.
export function deriveSetupCode(secret: string) {
  const digest = createHmac("sha256", secret)
    .update("corecrm-setup-code")
    .digest("hex");
  return `${digest.slice(0, 4)}-${digest.slice(4, 8)}-${digest.slice(8, 12)}`;
}

export function runtimeUrlFor(adminUrl: string, secret: string) {
  const url = new URL(adminUrl);
  url.username = runtimeLogin;
  url.password = deriveRuntimePassword(secret);
  return url.toString();
}

async function readMigrations(folder: URL) {
  const names = await readdir(fileURLToPath(folder)).catch(() => []);
  const files: Record<string, string> = {};
  for (const name of names)
    if (name.endsWith(".sql"))
      files[name] = await readFile(new URL(name, folder), "utf8");
  return parseMigrations(files);
}

// Prepares an empty database with the application tables and creates the
// restricted login the running application uses. Safe to run on every start.
// Brings an existing database up to the version this release expects, one
// numbered migration at a time, each in its own transaction.
async function upgradeDatabase(client: PoolClient, schemaFile: URL) {
  const migrations = await readMigrations(new URL("migrations/", schemaFile));
  // Databases created before versions were recorded are at the baseline.
  await client.query(
    "create table if not exists public.schema_version (version integer not null)",
  );
  await client.query(
    "create unique index if not exists schema_version_single_row on public.schema_version ((true))",
  );
  await client.query(
    "insert into public.schema_version (version) select $1 where not exists (select 1 from public.schema_version)",
    [baselineVersion],
  );
  const current = Number(
    (
      await client.query<{ version: number }>(
        "select version from public.schema_version",
      )
    ).rows[0]?.version,
  );
  if (current > latestVersion(migrations))
    throw new BootstrapError(
      "This database was created by a newer version of CoreCRM. Install the newer version instead of an older one.",
    );
  for (const migration of pendingMigrations(migrations, current)) {
    try {
      await client.query("begin");
      await client.query(migration.sql);
      await client.query("update public.schema_version set version = $1", [
        migration.version,
      ]);
      await client.query("commit");
      console.log(`Upgraded the database to version ${migration.version}.`);
    } catch {
      await client.query("rollback").catch(() => undefined);
      throw new BootstrapError(
        `Upgrading the database to version ${migration.version} (${migration.name}) failed and was undone. Restore a backup or report this.`,
      );
    }
  }
}

export async function bootstrapDatabase(
  adminUrl: string,
  secret: string,
  schemaFile: URL,
): Promise<{ created: boolean }> {
  const admin = new Pool({
    connectionString: adminUrl,
    max: 1,
    connectionTimeoutMillis: 10_000,
  });
  const client = await admin.connect().catch(() => {
    throw new BootstrapError(
      "Cannot connect to the database in DATABASE_ADMIN_URL. Check the address and password.",
    );
  });
  try {
    await client.query("select pg_advisory_lock($1)", [bootstrapLock]);
    const installed = await client.query<{ ready: boolean }>(
      "select to_regclass('public.workspaces') is not null as ready",
    );
    let created = false;
    if (!installed.rows[0]?.ready) {
      const others = await client.query(
        "select 1 from pg_catalog.pg_tables where schemaname = 'public' limit 1",
      );
      if (others.rowCount)
        throw new BootstrapError(
          "The database already contains other tables. Use an empty database for CoreCRM.",
        );
      const schema = await readFile(schemaFile, "utf8").catch(() => {
        throw new BootstrapError(
          "The database schema file is missing from this installation.",
        );
      });
      await client.query(schema);
      created = true;
    }
    if (!created) await upgradeDatabase(client, schemaFile);
    const password = deriveRuntimePassword(secret);
    try {
      const exists = await client.query(
        "select 1 from pg_catalog.pg_roles where rolname = $1",
        [runtimeLogin],
      );
      // The password is hexadecimal, so quoting it as a literal is safe here.
      await client.query(
        `${exists.rowCount ? "alter" : "create"} role ${runtimeLogin} login password '${password}'`,
      );
      await client.query(`grant corecrm_runtime to ${runtimeLogin}`);
    } catch {
      throw new BootstrapError(
        "The database login in DATABASE_ADMIN_URL cannot create the restricted application login. Use the database owner, or create the login yourself and set DATABASE_URL instead.",
      );
    }
    return { created };
  } finally {
    await client
      .query("select pg_advisory_unlock($1)", [bootstrapLock])
      .catch(() => undefined);
    client.release();
    await admin.end();
  }
}
