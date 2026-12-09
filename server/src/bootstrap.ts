import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";

const bootstrapLock = 19401730;
export const runtimeLogin = "corecrm_app";

export class BootstrapError extends Error {}

// The restricted login's password is derived from AUTH_SECRET, so a deployment
// needs one secret, and the login cannot be used without the application's secret.
export function deriveRuntimePassword(secret: string) {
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

// Prepares an empty database with the application tables and creates the
// restricted login the running application uses. Safe to run on every start.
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
