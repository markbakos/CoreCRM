import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
// The same bootstrap schema the server uses, so rules and constraints are identical.
import schema from "../../server/schema.sql?raw";
import {
  latestVersion,
  parseMigrations,
  pendingMigrations,
} from "../../server/src/migrations";

const migrations = parseMigrations(
  import.meta.glob("../../server/migrations/*.sql", {
    query: "?raw",
    import: "default",
    eager: true,
  }) as Record<string, string>,
);

// Part-of-a-word search needs the same trigram extension the server uses.
const extensions = { pg_trgm };
const dataDir = "idb://corecrm-local";
const databaseName = "/pglite/corecrm-local";

// Data saved by an earlier release is moved forward the same way the server does it.
async function upgradeLocalDatabase(db: PGlite) {
  await db.exec(
    "create table if not exists public.schema_version (version integer not null); insert into public.schema_version (version) select 1 where not exists (select 1 from public.schema_version)",
  );
  const { rows } = await db.query<{ version: number }>(
    "select version from public.schema_version",
  );
  const current = Number(rows[0]?.version);
  if (current > latestVersion(migrations))
    throw new Error("These saved records come from a newer CoreCRM.");
  for (const migration of pendingMigrations(migrations, current))
    await db.transaction(async (tx) => {
      await tx.exec(migration.sql);
      await tx.query("update public.schema_version set version = $1", [
        migration.version,
      ]);
    });
}

let opened: Promise<PGlite> | undefined;

export function openLocalDatabase() {
  opened ??= (async () => {
    const db = new PGlite(dataDir, { extensions });
    await db.waitReady;
    const installed = await db.query<{ ready: boolean }>(
      "select to_regclass('public.workspaces') is not null as ready",
    );
    if (!installed.rows[0]?.ready) await db.exec(schema);
    else await upgradeLocalDatabase(db);
    return db;
  })();
  return opened;
}

// Browser storage allows only one writer, so one tab at a time owns the data.
export function claimBrowserLock() {
  return new Promise<boolean>((resolve) => {
    void navigator.locks.request(
      "corecrm-local-data",
      { ifAvailable: true },
      (lock) => {
        resolve(lock !== null);
        // Hold the lock until this tab closes.
        return lock ? new Promise<never>(() => undefined) : undefined;
      },
    );
  });
}

function deleteStorage() {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

export async function createBackup() {
  const db = await openLocalDatabase();
  return (await db.dumpDataDir("gzip")) as Blob;
}

export async function restoreBackup(file: Blob) {
  const db = await openLocalDatabase();
  await db.close();
  opened = undefined;
  await deleteStorage();
  const restored = new PGlite(dataDir, { loadDataDir: file, extensions });
  await restored.waitReady;
  const check = await restored.query<{ ready: boolean }>(
    "select to_regclass('public.workspaces') is not null as ready",
  );
  await restored.close();
  if (!check.rows[0]?.ready) {
    await deleteStorage();
    throw new Error("That file is not a CoreCRM backup.");
  }
}

export async function eraseLocalData() {
  const db = await openLocalDatabase();
  await db.close();
  opened = undefined;
  await deleteStorage();
}
