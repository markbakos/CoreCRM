import { Chip } from "../../shared/ui/Chip";
import { Button } from "../../shared/ui/Button";
import { describeRecurrence, dueChip, type Task } from "./model";
import "./tasks.css";

type TaskRowProps = {
  task: Task;
  /** Show which record the task belongs to; off inside that record. */
  showRecord?: boolean;
  onToggle: (task: Task) => void;
  onOpen: (task: Task) => void;
  onOpenRecord?: (task: Task) => void;
};

export function TaskRow({
  task,
  showRecord = false,
  onToggle,
  onOpen,
  onOpenRecord,
}: TaskRowProps) {
  const due = dueChip(task);
  const isDone = task.bucket === "done";
  return (
    <li className="task-row">
      <input
        type="checkbox"
        checked={isDone}
        aria-label={`${isDone ? "Reopen" : "Complete"}: ${task.title}`}
        onChange={() => onToggle(task)}
      />
      <div className="task-main">
        <Button
          variant="text"
          className="task-title"
          data-done={isDone || undefined}
          onClick={() => onOpen(task)}
        >
          {task.title}
        </Button>
        {(showRecord && task.recordName) ||
        task.assigneeName ||
        task.recurrence ? (
          <span className="task-meta">
            {showRecord && task.recordName && onOpenRecord ? (
              <Button
                variant="text"
                size="sm"
                onClick={() => onOpenRecord(task)}
              >
                {task.recordName}
              </Button>
            ) : null}
            {task.assigneeName}
            {task.recurrence && (
              <span>{describeRecurrence(task.recurrence)}</span>
            )}
          </span>
        ) : null}
      </div>
      {task.dueOn || isDone ? (
        <Chip variant={due.variant}>{due.text}</Chip>
      ) : null}
    </li>
  );
}
