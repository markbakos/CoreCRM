import { useState } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { Button } from "../../shared/ui/Button";
import {
  EditorContent,
  EditorDialog,
  EditorFooter,
} from "../../shared/ui/EditorDialog";
import { FormField, FormPair, FormSection } from "../../shared/ui/FormField";
import { Hint } from "../../shared/ui/Notice";
import { Actions } from "../../shared/ui/Stack";
import {
  dateAfter,
  reminderLabel,
  reminderOffsets,
  type ReminderOffset,
  type Task,
  type TaskFields,
  type TaskMember,
} from "./model";
import { RecurrenceField } from "./RecurrenceField";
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
  /** Holds back an open task's reminder until the given time. */
  onSnooze?: (until: Date) => Promise<void>;
  onClose: () => void;
};

/** The ready-made snooze times, worked out when the dialog draws. */
function snoozeChoices(now = new Date()) {
  const at = (days: number, hour: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour);
  return [
    { label: "1 hour", until: new Date(now.getTime() + 3_600_000) },
    { label: "until tomorrow morning", until: at(1, 9) },
    { label: "until next week", until: at(7, 9) },
  ];
}

/** What depends on a due date, cleared with it. */
const noDate = {
  dueTime: null,
  remindBeforeMinutes: null,
  recurrence: null,
} as const;

export function TaskEditor({
  task,
  members,
  currentUserId,
  context,
  onSave,
  onRemove,
  onSnooze,
  onClose,
}: TaskEditorProps) {
  const [original] = useState<TaskFields>(() => ({
    title: task?.title ?? "",
    assigneeId: task ? task.assigneeId : currentUserId,
    dueOn: task?.dueOn ?? null,
    dueTime: task?.dueTime ?? null,
    remindBeforeMinutes: task?.remindBeforeMinutes ?? null,
    recurrence: task?.recurrence ?? null,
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
                      ...(event.target.value ? {} : noDate),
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
                  onClick={() => setDraft({ ...draft, dueOn: null, ...noDate })}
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
          <FormSection heading="Reminder and repeat">
            <FormField
              label="Remind the assignee"
              hint={
                !draft.dueOn
                  ? "Set a due date to be reminded."
                  : draft.dueTime
                    ? undefined
                    : "Without a time, a task is due at 09:00."
              }
            >
              <select
                name="remind"
                disabled={isPending || !draft.dueOn}
                value={draft.remindBeforeMinutes ?? ""}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    remindBeforeMinutes:
                      event.target.value === ""
                        ? null
                        : (Number(event.target.value) as ReminderOffset),
                  })
                }
              >
                <option value="">No reminder</option>
                {reminderOffsets.map((offset) => (
                  <option key={offset} value={offset}>
                    {reminderLabel[offset]}
                  </option>
                ))}
              </select>
            </FormField>
            <RecurrenceField
              value={draft.recurrence}
              isEnabled={!!draft.dueOn}
              isDisabled={isPending}
              onChange={(recurrence) => setDraft({ ...draft, recurrence })}
            />
            {task && !task.completedAt && onSnooze && task.dueOn && (
              <div role="group" aria-label="Snooze the reminder">
                {task.snoozedUntil && (
                  <Hint>
                    Snoozed until{" "}
                    {new Intl.DateTimeFormat(undefined, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    }).format(new Date(task.snoozedUntil))}
                    . Saving the task clears the snooze.
                  </Hint>
                )}
                <Actions align="start">
                  {snoozeChoices().map(({ label, until }) => (
                    <Button
                      key={label}
                      size="sm"
                      disabled={isPending}
                      onClick={async () => {
                        const done = await submit(async () => {
                          try {
                            await onSnooze(until);
                            return true;
                          } catch (cause) {
                            setError(
                              cause instanceof Error
                                ? cause.message
                                : "Could not snooze.",
                            );
                            return false;
                          }
                        });
                        if (done) onClose();
                      }}
                    >
                      Snooze {label}
                    </Button>
                  ))}
                </Actions>
              </div>
            )}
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
