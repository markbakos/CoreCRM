import { useCallback, useState } from "react";
import { useLoad } from "../../shared/hooks/useLoad";
import type { TasksApi } from "./api";
import type { RecordRef, Task } from "./model";
import { notifyTasksChanged } from "./revision";
import { TaskEditor } from "./TaskEditor";

type Target = {
  task: Task | null;
  record: RecordRef | null;
  context?: string;
  requestId: string;
};

/** Opens the task dialog for a new or an existing task and saves it. Render `dialog` anywhere. */
export function useTaskEditor(api: TasksApi, currentUserId: string) {
  const [target, setTarget] = useState<Target | null>(null);
  const loadMembers = useCallback(
    (signal: AbortSignal) => api.getMembers(signal),
    [api],
  );
  const members = useLoad(loadMembers, { isEnabled: !!target });
  const open = useCallback(
    (
      task: Task | null,
      options: { record?: RecordRef; context?: string } = {},
    ) =>
      setTarget({
        task,
        record: options.record ?? null,
        context: options.context,
        requestId: crypto.randomUUID(),
      }),
    [],
  );
  const dialog =
    target && members.state.status === "ready" ? (
      <TaskEditor
        key={
          target.task
            ? `${target.task.id}:${target.task.version}`
            : target.requestId
        }
        task={target.task}
        members={members.state.value}
        currentUserId={currentUserId}
        context={target.context}
        onSave={async (fields) => {
          if (target.task)
            await api.update(target.task.id, fields, target.task.version);
          else await api.create(fields, target.record, target.requestId);
          notifyTasksChanged();
        }}
        onRemove={
          target.task
            ? async () => {
                await api.archive(target.task!.id);
                notifyTasksChanged();
              }
            : undefined
        }
        onSnooze={
          target.task
            ? async (until) => {
                await api.snooze(target.task!.id, until);
                notifyTasksChanged();
              }
            : undefined
        }
        onClose={() => setTarget(null)}
      />
    ) : null;
  return { open, dialog };
}
