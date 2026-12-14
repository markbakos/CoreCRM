import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "../../shared/ui/Button";
import { ErrorState } from "../../shared/ui/EmptyState";
import { Notice, StatusMessage } from "../../shared/ui/Notice";
import { createServerTasksApi } from "./api";
import { dateAfter, type RecordRef, type Task } from "./model";
import { notifyTasksChanged } from "./revision";
import { TaskRow } from "./TaskRow";
import { useTaskActions, useTaskList } from "./useTasks";
import { useTaskEditor } from "./useTaskEditor";
import "./tasks.css";

type RecordTasksProps = {
  workspaceId: string;
  currentUserId: string;
  record: RecordRef;
  recordName: string;
};

/** The open and finished tasks of one record, with a one-line way to add another. */
export function RecordTasks({
  workspaceId,
  currentUserId,
  record,
  recordName,
}: RecordTasksProps) {
  const api = useMemo(() => createServerTasksApi(workspaceId), [workspaceId]);
  const filters = useMemo(() => ({ status: "all" as const, record }), [record]);
  const { state, reload } = useTaskList(api, filters);
  const [title, setTitle] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [error, setError] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  const actions = useTaskActions(api, setError);
  const editor = useTaskEditor(api, currentUserId);

  async function handleAdd() {
    const trimmed = title.trim();
    if (!trimmed || isAdding) return;
    setIsAdding(true);
    setError("");
    try {
      await api.create(
        {
          title: trimmed,
          assigneeId: currentUserId,
          dueOn: dueOn || null,
          dueTime: null,
          remindBeforeMinutes: null,
          recurrence: null,
        },
        record,
        crypto.randomUUID(),
      );
      setTitle("");
      setDueOn("");
      notifyTasksChanged();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not add the task.",
      );
    } finally {
      setIsAdding(false);
    }
  }
  const openTask = (task: Task) => editor.open(task);
  return (
    <section aria-label="Tasks" className="record-tasks">
      <form
        className="task-add"
        onSubmit={(event) => {
          event.preventDefault();
          void handleAdd();
        }}
      >
        <input
          type="text"
          aria-label="New task"
          placeholder="Add a task…"
          maxLength={200}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <input
          type="date"
          aria-label="Due date"
          value={dueOn}
          onChange={(event) => setDueOn(event.target.value)}
        />
        <Button type="submit" disabled={isAdding || !title.trim()}>
          <Plus size={16} aria-hidden="true" /> Add
        </Button>
      </form>
      <div className="task-quick-dates" role="group" aria-label="Quick dates">
        <Button size="sm" onClick={() => setDueOn(dateAfter(0))}>
          Today
        </Button>
        <Button size="sm" onClick={() => setDueOn(dateAfter(1))}>
          Tomorrow
        </Button>
        <Button size="sm" onClick={() => setDueOn(dateAfter(7))}>
          Next week
        </Button>
      </div>
      {error && <Notice variant="error">{error}</Notice>}
      {state.status === "loading" ? (
        <StatusMessage>Loading tasks…</StatusMessage>
      ) : state.status === "error" ? (
        <ErrorState message={state.message} onRetry={reload} />
      ) : state.value.items.length === 0 ? (
        <StatusMessage>
          No tasks for {recordName}. Add the next step above.
        </StatusMessage>
      ) : (
        <ul className="task-list">
          {[...state.value.items]
            .sort(
              (a, b) =>
                Number(a.bucket === "done") - Number(b.bucket === "done"),
            )
            .map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                onToggle={(item) => void actions.toggle(item)}
                onOpen={openTask}
              />
            ))}
        </ul>
      )}
      {editor.dialog}
    </section>
  );
}
