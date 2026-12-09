import { PGlite } from "@electric-sql/pglite";
// The same bootstrap schema the server uses, so rules and constraints are identical.
import schema from "../../server/schema.sql?raw";

const dataDir = "idb://corecrm-local";
const databaseName = "/pglite/corecrm-local";

let opened: Promise<PGlite> | undefined;

export function openLocalDatabase() {
  opened ??= (async () => {
    const db = new PGlite(dataDir);
    await db.waitReady;
    const installed = await db.query<{ ready: boolean }>(
      "select to_regclass('public.workspaces') is not null as ready",
    );
    if (!installed.rows[0]?.ready) await db.exec(schema);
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
  const restored = new PGlite(dataDir, { loadDataDir: file });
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
