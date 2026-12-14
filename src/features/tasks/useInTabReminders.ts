import { useEffect, useRef } from "react";
import { useToast } from "../../shared/ui/Toast";
import type { TasksApi } from "./api";
import { dueReminders, reminderKey } from "./dueReminders";
import { notifyTasksChanged, useTasksRevision } from "./revision";

const storageKey = "corecrm.reminders.shown";
const checkEveryMs = 30_000;

function loadShown() {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(storageKey) ?? "[]",
    );
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === "string")
        : [],
    );
  } catch {
    return new Set<string>();
  }
}

/**
 * The browser-only edition has no background worker, so reminders show as a message while the tab is open:
 * checked every half minute and when the tab comes back, each shown once.
 */
export function useInTabReminders(api: TasksApi | null, isEnabled: boolean) {
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const revision = useTasksRevision();
  useEffect(() => {
    if (!api || !isEnabled) return;
    let isActive = true;
    const check = async () => {
      try {
        const { items } = await api.list({ assignee: "me", status: "open" });
        if (!isActive) return;
        const shown = loadShown();
        for (const { task, at } of dueReminders(items, new Date(), shown)) {
          shown.add(reminderKey(task, at));
          toastRef.current({
            message: `Task due: ${task.title}`,
            durationMs: 15_000,
            action: {
              label: "Snooze 1 hour",
              onAction: () =>
                void api
                  .snooze(task.id, new Date(Date.now() + 3_600_000))
                  .then(notifyTasksChanged),
            },
          });
        }
        // Only keys that can still matter are kept, so the list does not grow for ever.
        localStorage.setItem(
          storageKey,
          JSON.stringify([...shown].slice(-200)),
        );
      } catch {
        // A failed check is tried again at the next one.
      }
    };
    void check();
    const timer = setInterval(() => void check(), checkEveryMs);
    const handleVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", handleVisible);
    return () => {
      isActive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, [api, isEnabled, revision]);
}
