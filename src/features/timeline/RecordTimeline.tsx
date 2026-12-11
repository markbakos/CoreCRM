import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive,
  ArrowRightLeft,
  CircleCheck,
  CirclePlus,
  Coins,
  Phone,
  RotateCcw,
  StickyNote,
  UserRound,
  Users,
} from "lucide-react";
import { z } from "zod";
import { useLoad } from "../../shared/hooks/useLoad";
import { isLocalMode } from "../../shared/lib/appMode";
import { apiRequest } from "../../shared/lib/apiRequest";
import { Button } from "../../shared/ui/Button";
import { ErrorState } from "../../shared/ui/EmptyState";
import { InlineField } from "../../shared/ui/ToolbarFields";
import { StatusMessage } from "../../shared/ui/Notice";
import * as Timeline from "../../shared/ui/Timeline";
import { useTasksRevision } from "../tasks";
import { createServerTimelineApi } from "./api";
import {
  describeActivity,
  type Activity,
  type NoteKind,
  type RecordType,
  type TimelineFilter,
} from "./model";
import { NoteBody } from "./NoteBody";
import { NoteComposer } from "./NoteComposer";
import { WatchToggle } from "./WatchToggle";
import "./timeline.css";

const dateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});
const filters: { value: TimelineFilter; label: string }[] = [
  { value: "all", label: "All activity" },
  { value: "notes", label: "Notes and calls" },
  { value: "tasks", label: "Tasks" },
  { value: "changes", label: "Changes" },
];
const noteIcon: Record<NoteKind, typeof StickyNote> = {
  note: StickyNote,
  call: Phone,
  meeting: Users,
};
const eventIcon: Record<string, typeof StickyNote> = {
  created: CirclePlus,
  archived: Archive,
  restored: RotateCcw,
  stage_changed: ArrowRightLeft,
  owner_changed: UserRound,
  amount_changed: Coins,
  task_created: CirclePlus,
  task_completed: CircleCheck,
  task_reopened: RotateCcw,
};

type RecordTimelineProps = {
  workspaceId: string;
  record: { type: RecordType; id: string };
  currentUserId: string;
  /** Owners and admins may edit anyone's notes. */
  canEditAnyNote: boolean;
};

export function RecordTimeline({
  workspaceId,
  record,
  currentUserId,
  canEditAnyNote,
}: RecordTimelineProps) {
  const api = useMemo(
    () => createServerTimelineApi(workspaceId),
    [workspaceId],
  );
  const loadPeople = useCallback(
    (signal: AbortSignal) =>
      apiRequest(
        `/api/workspaces/${workspaceId}/members`,
        z.object({
          items: z.array(z.object({ userId: z.string(), name: z.string() })),
        }),
        { signal },
      ).then((value) =>
        value.items.filter((person) => person.userId !== currentUserId),
      ),
    [workspaceId, currentUserId],
  );
  const people = useLoad(loadPeople);
  const [filter, setFilter] = useState<TimelineFilter>("all");
  const [revision, setRevision] = useState(0);
  const tasksRevision = useTasksRevision();
  const load = useCallback(
    (signal: AbortSignal) => api.getTimeline(record, filter, null, signal),
    // A change to a note or task reloads the first page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, record.type, record.id, filter, revision, tasksRevision],
  );
  const { state, reload } = useLoad(load);
  const [older, setOlder] = useState<{
    items: Activity[];
    cursor: number | null;
  } | null>(null);
  const [moreError, setMoreError] = useState("");
  // A fresh first page replaces anything loaded below it.
  useEffect(() => setOlder(null), [state]);

  async function showEarlier(cursor: number) {
    setMoreError("");
    try {
      const page = await api.getTimeline(record, filter, cursor);
      setOlder((current) => ({
        items: [...(current?.items ?? []), ...page.items],
        cursor: page.nextCursor,
      }));
    } catch (cause) {
      setMoreError(
        cause instanceof Error ? cause.message : "Could not load more.",
      );
    }
  }
  async function handleChange(
    id: string,
    input: { body?: string; pinned?: boolean },
  ) {
    await api.updateNote(id, input);
    setRevision((value) => value + 1);
  }
  const canEdit = (authorId: string) =>
    canEditAnyNote || authorId === currentUserId;

  const content = (() => {
    if (state.status === "loading")
      return <StatusMessage>Loading timeline…</StatusMessage>;
    if (state.status === "error")
      return <ErrorState message={state.message} onRetry={reload} />;
    const { pinned, items, nextCursor } = state.value;
    const all = [...items, ...(older?.items ?? [])];
    const cursor = older ? older.cursor : nextCursor;
    if (!pinned.length && !all.length)
      return (
        <StatusMessage>
          {filter === "all"
            ? "Nothing here yet. Add a note or a task to start the history."
            : "Nothing matches this filter."}
        </StatusMessage>
      );
    return (
      <>
        <Timeline.Root aria-label="Timeline">
          {pinned.map((note) => {
            const Icon = noteIcon[note.kind];
            return (
              <Timeline.Item
                key={note.id}
                marker={<Icon size={14} />}
                className="note-pinned"
              >
                <Timeline.Header>
                  <strong>{note.authorName}</strong> pinned a note
                  <Timeline.Time dateTime={note.createdAt}>
                    {dateTime.format(new Date(note.createdAt))}
                  </Timeline.Time>
                </Timeline.Header>
                <NoteBody
                  note={note}
                  canEdit={canEdit(note.authorId)}
                  onChange={handleChange}
                />
              </Timeline.Item>
            );
          })}
          {all.map((activity) => {
            const Icon = activity.note
              ? noteIcon[activity.note.kind]
              : (eventIcon[activity.kind] ?? CirclePlus);
            return (
              <Timeline.Item key={activity.id} marker={<Icon size={14} />}>
                <Timeline.Header>
                  <strong>{activity.actorName ?? "Someone"}</strong>{" "}
                  {activity.note
                    ? `added a ${activity.note.kind}`
                    : describeActivity(activity, record.type)}
                  <Timeline.Time dateTime={activity.occurredAt}>
                    {dateTime.format(new Date(activity.occurredAt))}
                  </Timeline.Time>
                </Timeline.Header>
                {activity.note && (
                  <NoteBody
                    note={activity.note}
                    canEdit={canEdit(activity.note.authorId)}
                    onChange={handleChange}
                  />
                )}
              </Timeline.Item>
            );
          })}
        </Timeline.Root>
        {moreError && <StatusMessage role="alert">{moreError}</StatusMessage>}
        {cursor !== null && (
          <Button onClick={() => void showEarlier(cursor)}>
            Show earlier activity
          </Button>
        )}
      </>
    );
  })();

  return (
    <section aria-label="Timeline" className="record-timeline">
      {!isLocalMode && (
        <WatchToggle workspaceId={workspaceId} record={record} />
      )}
      <NoteComposer
        people={people.state.status === "ready" ? people.state.value : []}
        onAdd={async (input) => {
          await api.addNote(record, input);
          setRevision((value) => value + 1);
        }}
      />
      <InlineField>
        <select
          aria-label="Show"
          value={filter}
          onChange={(event) => setFilter(event.target.value as TimelineFilter)}
        >
          {filters.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </InlineField>
      {content}
    </section>
  );
}
