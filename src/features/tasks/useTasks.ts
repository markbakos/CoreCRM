import { useCallback } from "react";
import { useLoad } from "../../shared/hooks/useLoad";
import { useToast } from "../../shared/ui/Toast";
import type { TaskFilters, TasksApi } from "./api";
import type { Task } from "./model";
import { notifyTasksChanged, useTasksRevision } from "./revision";

/** Loads a task list and reloads it whenever any task anywhere changes. */
export function useTaskList(api: TasksApi, filters: TaskFilters) {
  const revision = useTasksRevision();
  const key = JSON.stringify(filters);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for `filters`.
  const load = useCallback(
    (signal: AbortSignal) => api.list(filters, signal),
    // The revision makes every list refetch after a change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, key, revision],
  );
  return useLoad(load);
}

/** Completing and reopening with an Undo, and removing; each tells every list to reload. */
export function useTaskActions(
  api: TasksApi,
  onError: (message: string) => void,
) {
  const toast = useToast();
  const toggle = useCallback(
    async (task: Task) => {
      const isDone = task.bucket === "done";
      try {
        await (isDone ? api.reopen(task.id) : api.complete(task.id));
        notifyTasksChanged();
        toast({
          message: isDone
            ? `Reopened “${task.title}”.`
            : `Completed “${task.title}”.`,
          action: {
            label: "Undo",
            onAction: () => {
              void (isDone ? api.complete(task.id) : api.reopen(task.id)).then(
                notifyTasksChanged,
                (error: unknown) =>
                  onError(
                    error instanceof Error ? error.message : "Could not undo.",
                  ),
              );
            },
          },
        });
      } catch (error) {
        onError(
          error instanceof Error ? error.message : "Could not update the task.",
        );
      }
    },
    [api, toast, onError],
  );
  const remove = useCallback(
    async (task: Task) => {
      try {
        await api.archive(task.id);
        notifyTasksChanged();
      } catch (error) {
        onError(
          error instanceof Error ? error.message : "Could not remove the task.",
        );
      }
    },
    [api, onError],
  );
  return { toggle, remove };
}
