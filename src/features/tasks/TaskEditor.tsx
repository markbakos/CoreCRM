import { useState } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { Button } from "../../shared/ui/Button";
import {
  EditorContent,
  EditorDialog,
  EditorFooter,
} from "../../shared/ui/EditorDialog";
import { FormField, FormPair, FormSection } from "../../shared/ui/FormField";
import { Actions } from "../../shared/ui/Stack";
import {
  dateAfter,
  type Task,
  type TaskFields,
  type TaskMember,
} from "./model";
import "./tasks.css";

type TaskEditorProps = {
  /** The task being edited, or null to create one. */
  task: Task | null;
  members: readonly TaskMember[];
  currentUserId: string;
  /** Names what a new task will be attached to, so the dialog can say so. */
  context?: string;
  onSave: (fields: TaskFields) => Promise<void>;
  onRemove?: () => Promise<void>;
  onClose: () => void;
};

export function TaskEditor({
  task,
  members,
  currentUserId,
  context,
  onSave,
  onRemove,
  onClose,
}: TaskEditorProps) {
  const [original] = useState<TaskFields>(() => ({
    title: task?.title ?? "",
    assigneeId: task ? task.assigneeId : currentUserId,
    dueOn: task?.dueOn ?? null,
    dueTime: task?.dueTime ?? null,
  }));
  const [draft, setDraft] = useState(original);
  const [error, setError] = useState("");
  const { isPending, submit } = useAsyncSubmit();
  const isDirty = JSON.stringify(draft) !== JSON.stringify(original);
  return (
    <EditorDialog
      title={task ? "Edit task" : "New task"}
      context={task?.recordName ?? context}
      isDirty={isDirty}
      isBusy={isPending}
      onClose={onClose}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const title = draft.title.trim();
          if (!title) return setError("Enter what needs to be done.");
          setError("");
          const saved = await submit(async () => {
            try {
              await onSave({ ...draft, title });
              return true;
            } catch (cause) {
              setError(
                cause instanceof Error ? cause.message : "Could not save.",
              );
              return false;
            }
          });
          if (saved) onClose();
        }}
      >
        <EditorContent>
          <FormSection heading="Task">
            <FormField label="What needs to be done">
              <input
                required
                autoFocus
                maxLength={200}
                name="title"
                disabled={isPending}
                value={draft.title}
                onChange={(event) =>
                  setDraft({ ...draft, title: event.target.value })
                }
              />
            </FormField>
            <FormPair>
              <FormField label="Due date">
                <input
                  type="date"
                  name="dueOn"
                  disabled={isPending}
                  value={draft.dueOn ?? ""}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      dueOn: event.target.value || null,
                      dueTime: event.target.value ? draft.dueTime : null,
                    })
                  }
                />
              </FormField>
              <FormField label="Time (optional)">
                <input
                  type="time"
                  name="dueTime"
                  disabled={isPending || !draft.dueOn}
                  value={draft.dueTime ?? ""}
                  onChange={(event) =>
                    setDraft({ ...draft, dueTime: event.target.value || null })
                  }
                />
              </FormField>
            </FormPair>
            <div
              className="task-quick-dates"
              role="group"
              aria-label="Quick dates"
            >
              {(
                [
                  ["Today", 0],
                  ["Tomorrow", 1],
                  ["Next week", 7],
                ] as const
              ).map(([label, days]) => (
                <Button
                  key={label}
                  size="sm"
                  disabled={isPending}
                  onClick={() => setDraft({ ...draft, dueOn: dateAfter(days) })}
                >
                  {label}
                </Button>
              ))}
              {draft.dueOn && (
                <Button
                  variant="text"
                  size="sm"
                  disabled={isPending}
                  onClick={() =>
                    setDraft({ ...draft, dueOn: null, dueTime: null })
                  }
                >
                  Clear date
                </Button>
              )}
            </div>
            <FormField label="Assigned to">
              <select
                name="assignee"
                disabled={isPending}
                value={draft.assigneeId ?? ""}
                onChange={(event) =>
                  setDraft({ ...draft, assigneeId: event.target.value || null })
                }
              >
                <option value="">Unassigned</option>
                {members.map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.userId === currentUserId
                      ? `${member.name} (you)`
                      : member.name}
                  </option>
                ))}
              </select>
            </FormField>
          </FormSection>
        </EditorContent>
        <EditorFooter error={error}>
          {task && onRemove && (
            <Actions align="start">
              <Button
                disabled={isPending}
                onClick={async () => {
                  if (!window.confirm("Remove this task?")) return;
                  const removed = await submit(async () => {
                    try {
                      await onRemove();
                      return true;
                    } catch (cause) {
                      setError(
                        cause instanceof Error
                          ? cause.message
                          : "Could not remove.",
                      );
                      return false;
                    }
                  });
                  if (removed) onClose();
                }}
              >
                Remove task
              </Button>
            </Actions>
          )}
          <Button variant="primary" type="submit" disabled={isPending}>
            {isPending ? "Saving…" : "Save task"}
          </Button>
        </EditorFooter>
      </form>
    </EditorDialog>
  );
}
