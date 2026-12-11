import { useCallback, useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useLoad } from "../../shared/hooks/useLoad";
import {
  addDays,
  addMonths,
  monthWeeks,
  todayText,
} from "../../shared/lib/calendarDates";
import { isLocalMode } from "../../shared/lib/appMode";
import { Button, IconButton } from "../../shared/ui/Button";
import { CalendarGrid } from "../../shared/ui/CalendarGrid";
import { Chip } from "../../shared/ui/Chip";
import { EmptyState, ErrorState } from "../../shared/ui/EmptyState";
import { Form, FormField } from "../../shared/ui/FormField";
import { Notice, StatusMessage } from "../../shared/ui/Notice";
import { PageHeading } from "../../shared/ui/PageHeading";
import { Actions, Stack } from "../../shared/ui/Stack";
import { Surface } from "../../shared/ui/Surface";
import { InlineField } from "../../shared/ui/ToolbarFields";
import {
  completeTask,
  getRange,
  rescheduleTask,
  type CalendarTask,
} from "./api";
import { CalendarFeed } from "./CalendarFeed";

const monthName = (date: string) =>
  new Intl.DateTimeFormat(undefined, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
const dayName = (date: string) =>
  new Intl.DateTimeFormat(undefined, {
    dateStyle: "full",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));

/** Tasks and expected deal closes by day, with a way to move or finish a task from the day's list. */
export function CalendarPage({ workspaceId }: { workspaceId: string }) {
  const today = todayText();
  const [selected, setSelected] = useState(today);
  const [who, setWho] = useState<"me" | "all">("me");
  const weeks = useMemo(() => monthWeeks(selected), [selected]);
  const from = weeks[0]![0]!;
  const to = weeks.at(-1)![6]!;
  const load = useCallback(
    (signal: AbortSignal) => getRange(workspaceId, from, to, who, signal),
    [workspaceId, from, to, who],
  );
  const range = useLoad(load);

  const items = useMemo(() => {
    const byDay = new Map<string, { tasks: CalendarTask[]; deals: number }>();
    if (range.state.status !== "ready") return byDay;
    const at = (date: string) => {
      const found = byDay.get(date) ?? { tasks: [], deals: 0 };
      byDay.set(date, found);
      return found;
    };
    for (const task of range.state.value.tasks) at(task.dueOn).tasks.push(task);
    for (const deal of range.state.value.deals)
      at(deal.expectedCloseOn).deals += 1;
    return byDay;
  }, [range.state]);

  const day = items.get(selected);
  const dealsToday =
    range.state.status === "ready"
      ? range.state.value.deals.filter((d) => d.expectedCloseOn === selected)
      : [];

  return (
    <>
      <PageHeading
        title="Calendar"
        icon={<CalendarDays size={18} aria-hidden="true" />}
      >
        <InlineField label="Show">
          <select
            value={who}
            onChange={(event) => setWho(event.target.value as "me" | "all")}
          >
            <option value="me">My tasks and deals</option>
            <option value="all">Everyone's</option>
          </select>
        </InlineField>
      </PageHeading>
      <Surface>
        <Stack gap="lg">
          <Actions>
            <IconButton
              aria-label="Previous month"
              onClick={() => setSelected(addMonths(selected, -1))}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </IconButton>
            <h2 aria-live="polite">{monthName(selected)}</h2>
            <IconButton
              aria-label="Next month"
              onClick={() => setSelected(addMonths(selected, 1))}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </IconButton>
            <Button onClick={() => setSelected(today)}>Today</Button>
          </Actions>
          {range.state.status === "error" && (
            <ErrorState message={range.state.message} onRetry={range.reload} />
          )}
          <CalendarGrid
            label={monthName(selected)}
            selected={selected}
            today={today}
            onSelect={setSelected}
            renderDay={(date) => {
              const found = items.get(date);
              if (!found) return null;
              const open = found.tasks.filter((t) => !t.completedAt).length;
              return (
                <>
                  {open > 0 && (
                    <Chip variant="info">
                      {open} {open === 1 ? "task" : "tasks"}
                    </Chip>
                  )}
                  {found.deals > 0 && (
                    <Chip variant="warning">
                      {found.deals} {found.deals === 1 ? "close" : "closes"}
                    </Chip>
                  )}
                </>
              );
            }}
          />
          {range.state.status === "loading" && (
            <StatusMessage>Loading…</StatusMessage>
          )}
          <DayList
            key={selected}
            workspaceId={workspaceId}
            date={selected}
            tasks={day?.tasks ?? []}
            deals={dealsToday}
            onChanged={range.reload}
          />
          {!isLocalMode && <CalendarFeed workspaceId={workspaceId} />}
        </Stack>
      </Surface>
    </>
  );
}

function DayList({
  workspaceId,
  date,
  tasks,
  deals,
  onChanged,
}: {
  workspaceId: string;
  date: string;
  tasks: CalendarTask[];
  deals: { id: string; title: string }[];
  onChanged: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Something went wrong.",
      );
    }
    onChanged();
  };
  return (
    <Stack gap="sm" as="section" aria-labelledby="day-title">
      <h2 id="day-title">{dayName(date)}</h2>
      {error && <Notice variant="error">{error}</Notice>}
      {tasks.length === 0 && deals.length === 0 && (
        <EmptyState title="Nothing planned for this day" />
      )}
      {tasks.map((task) => (
        <MovableTask
          key={task.id}
          task={task}
          onComplete={() => run(() => completeTask(workspaceId, task.id))}
          onMove={(to) => run(() => rescheduleTask(workspaceId, task, to))}
        />
      ))}
      {deals.map((deal) => (
        <p key={deal.id}>
          <Chip variant="warning">Expected close</Chip> {deal.title}
        </p>
      ))}
    </Stack>
  );
}

function MovableTask({
  task,
  onComplete,
  onMove,
}: {
  task: CalendarTask;
  onComplete: () => void;
  onMove: (date: string) => void;
}) {
  const [to, setTo] = useState(addDays(task.dueOn, 1));
  return (
    <Form
      aria-label={`Task: ${task.title}`}
      onSubmit={(event) => {
        event.preventDefault();
        if (to && to !== task.dueOn) onMove(to);
      }}
    >
      <p>
        {task.dueTime && <Chip>{task.dueTime}</Chip>} {task.title}
        {task.assigneeName && <> · {task.assigneeName}</>}
        {task.completedAt && <Chip variant="success">Done</Chip>}
      </p>
      {!task.completedAt && (
        <Actions>
          <FormField label="Move to">
            <input
              type="date"
              required
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </FormField>
          <Button type="submit" disabled={!to || to === task.dueOn}>
            Move
          </Button>
          <Button onClick={onComplete}>Mark done</Button>
        </Actions>
      )}
    </Form>
  );
}
