import { claimBrowserLock, openLocalDatabase } from "./database";
import { createLocalApi, installLocalApi } from "./localApi";

export type LocalStart = "ready" | "open-elsewhere" | "unsupported";

// Opens this browser's database and makes the app's /api requests use it.
export async function startLocalMode(): Promise<LocalStart> {
  if (!("locks" in navigator) || !("indexedDB" in window)) return "unsupported";
  if (!(await claimBrowserLock())) return "open-elsewhere";
  const db = await openLocalDatabase();
  installLocalApi(createLocalApi(db));
  return "ready";
}
