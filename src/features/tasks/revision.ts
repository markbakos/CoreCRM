import { useSyncExternalStore } from "react";

// Tasks show up on My day, on records and on board cards. Anything that changes one calls
// `notifyTasksChanged`, and every list that depends on tasks reloads when this number moves.
let revision = 0;
const listeners = new Set<() => void>();

export function notifyTasksChanged() {
  revision += 1;
  listeners.forEach((listener) => listener());
}

export function useTasksRevision() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => revision,
  );
}
