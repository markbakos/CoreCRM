import { useCallback, useMemo, useState } from "react";
import { CalendarCheck, Plus } from "lucide-react";
import { useLoad } from "../../shared/hooks/useLoad";
import { formatMoney } from "../../shared/lib/money";
import { Button } from "../../shared/ui/Button";
import { EmptyState, ErrorState } from "../../shared/ui/EmptyState";
import { Notice, StatusMessage } from "../../shared/ui/Notice";
import { PageHeading } from "../../shared/ui/PageHeading";
import { Section, Stack } from "../../shared/ui/Stack";
import { Surface } from "../../shared/ui/Surface";
import {
  TaskRow,
  createServerTasksApi,
  useTaskActions,
  useTaskEditor,
  useTaskList,
  useTasksRevision,
  type RecordRef,
  type Task,
  type TaskBucket,
} from "../tasks";
import { describeActivity } from "../timeline";
import { getHome } from "./api";
import "./home.css";

const sections: { bucket: TaskBucket[]; title: string }[] = [
  { bucket: ["overdue"], title: "Overdue" },
  { bucket: ["today"], title: "Today" },
  { bucket: ["upcoming"], title: "Next 7 days" },
  { bucket: ["later", "none"], title: "Later and without a date" },
];
const dateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

type MyDayPageProps = {
  workspaceId: string;
  currentUserId: string;
  onOpenRecord: (record: RecordRef) => void;
};

/** What this person has to do, and what needs a plan, on one page. */
export function MyDayPage({
  workspaceId,
  currentUserId,
  onOpenRecord,
}: MyDayPageProps) {
  const api = useMemo(() => createServerTasksApi(workspaceId), [workspaceId]);
  const filters = useMemo(
    () => ({ status: "open" as const, assignee: "me" }),
    [],
  );
  const tasks = useTaskList(api, filters);
  const revision = useTasksRevision();
  const loadHome = useCallback(
    (signal: AbortSignal) => getHome(workspaceId, signal),
    // Finishing a task changes both lists.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workspaceId, revision],
  );
  const home = useLoad(loadHome);
  const [error, setError] = useState("");
  const actions = useTaskActions(api, setError);
  const editor = useTaskEditor(api, currentUserId);
  const openRecord = (task: Task) =>
    task.recordType &&
    onOpenRecord({
      type: task.recordType,
      id: (task.dealId ?? task.contactId ?? task.companyId)!,
    });

  const open = tasks.state.status === "ready" ? tasks.state.value.items : [];
  const dueNow = open.filter(
    (task) => task.bucket === "overdue" || task.bucket === "today",
  ).length;
  return (
    <>
      <PageHeading
        title="My day"
        icon={<CalendarCheck size={18} aria-hidden="true" />}
        count={tasks.state.status === "ready" ? dueNow : undefined}
      >
        <Button variant="primary" onClick={() => editor.open(null)}>
          <Plus size={16} aria-hidden="true" /> New task
        </Button>
      </PageHeading>
      <Surface>
        <Stack gap="lg">
          {error && <Notice variant="error">{error}</Notice>}
          {tasks.state.status === "loading" ? (
            <StatusMessage>Loading your tasks…</StatusMessage>
          ) : tasks.state.status === "error" ? (
            <ErrorState message={tasks.state.message} onRetry={tasks.reload} />
          ) : open.length === 0 ? (
            <EmptyState
              title="Nothing planned"
              description="Add a task, or open a deal and plan its next step. Tasks assigned to you appear here."
            >
              <Button onClick={() => editor.open(null)}>New task</Button>
            </EmptyState>
          ) : (
            <>
              {tasks.state.value.truncated && (
                <Notice variant="warning">
                  Showing your first 200 tasks. Finish or reschedule some to see
                  the rest.
                </Notice>
              )}
              {sections.map(({ bucket, title }) => {
                const items = open.filter((task) =>
                  bucket.includes(task.bucket),
                );
                return items.length ? (
                  <Section key={title} aria-label={title}>
                    <h2>
                      {title}{" "}
                      <span className="resource-count">{items.length}</span>
                    </h2>
                    <ul className="task-list">
                      {items.map((task) => (
                        <TaskRow
                          key={task.id}
                          task={task}
                          showRecord
                          onToggle={(item) => void actions.toggle(item)}
                          onOpen={(item) => editor.open(item)}
                          onOpenRecord={openRecord}
                        />
                      ))}
                    </ul>
                  </Section>
                ) : null;
              })}
            </>
          )}
          {home.state.status === "ready" && (
            <>
              {home.state.value.dealsWithoutTask.length > 0 && (
                <Section aria-label="Deals without a next step">
                  <h2>Deals without a next step</h2>
                  <ul className="home-list">
                    {home.state.value.dealsWithoutTask.map((deal) => (
                      <li key={deal.id}>
                        <Button
                          variant="text"
                          onClick={() =>
                            onOpenRecord({ type: "deal", id: deal.id })
                          }
                        >
                          {deal.title}
                        </Button>
                        <span>
                          {[
                            deal.companyName,
                            deal.stageName,
                            formatMoney(deal.amountMinor, deal.currency),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Section>
              )}
              {home.state.value.recent.length > 0 && (
                <Section aria-label="Recent changes by your team">
                  <h2>Recent changes by your team</h2>
                  <ul className="home-list">
                    {home.state.value.recent.map((item) => (
                      <li key={item.seq}>
                        <span>
                          <strong>{item.actorName ?? "Someone"}</strong>{" "}
                          {item.kind === "note_added"
                            ? "added a note"
                            : describeActivity(item, item.subjectType)}
                          {" · "}
                          <Button
                            variant="text"
                            onClick={() =>
                              onOpenRecord({
                                type: item.subjectType,
                                id: item.subjectId,
                              })
                            }
                          >
                            {item.subjectName ?? "Open"}
                          </Button>
                        </span>
                        <time dateTime={item.occurredAt}>
                          {dateTime.format(new Date(item.occurredAt))}
                        </time>
                      </li>
                    ))}
                  </ul>
                </Section>
              )}
            </>
          )}
        </Stack>
      </Surface>
      {editor.dialog}
    </>
  );
}
