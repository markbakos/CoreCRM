import { Bell } from "lucide-react";
import { Button } from "../../shared/ui/Button";
import { Chip } from "../../shared/ui/Chip";
import { EmptyState, ErrorState } from "../../shared/ui/EmptyState";
import { PageHeading } from "../../shared/ui/PageHeading";
import { StatusMessage } from "../../shared/ui/Notice";
import { Actions, Stack } from "../../shared/ui/Stack";
import { Surface } from "../../shared/ui/Surface";
import * as Timeline from "../../shared/ui/Timeline";
import type { AppNotification } from "./api";
import { NotificationSettings } from "./NotificationSettings";
import type { NotificationFeed } from "./useNotificationFeed";

const pageFor = { company: "companies", contact: "contacts", deal: "pipeline" };

/** Where a notification takes you: the record it is about, or My day for a task. */
export function notificationHref(item: AppNotification, workspaceId: string) {
  if (!item.subjectType || !item.subjectId) return null;
  if (item.subjectType === "task") return `#home?workspace=${workspaceId}`;
  return `#${pageFor[item.subjectType]}?workspace=${workspaceId}&open=${item.subjectType}:${item.subjectId}`;
}

export function NotificationsPage({
  workspaceId,
  feed,
}: {
  workspaceId: string;
  feed: NotificationFeed;
}) {
  const { state } = feed;
  const unread = state.status === "ready" ? state.value.unread : 0;
  return (
    <>
      <PageHeading
        title="Notifications"
        icon={<Bell size={18} aria-hidden="true" />}
        count={unread ? `${unread} unread` : undefined}
      >
        {unread > 0 && (
          <Button onClick={() => void feed.markRead({ all: true })}>
            Mark all as read
          </Button>
        )}
      </PageHeading>
      <Surface measure="form">
        <Stack gap="lg">
          {state.status === "loading" && (
            <StatusMessage>Loading notifications…</StatusMessage>
          )}
          {state.status === "error" && (
            <ErrorState message={state.message} onRetry={feed.reload} />
          )}
          {state.status === "ready" && state.value.items.length === 0 && (
            <EmptyState
              title="Nothing yet"
              description="Reminders, mentions and changes to records you follow show up here."
            />
          )}
          {state.status === "ready" && state.value.items.length > 0 && (
            <Timeline.Root aria-label="Notifications">
              {state.value.items.map((item) => {
                const href = notificationHref(item, workspaceId);
                return (
                  <Timeline.Item key={item.id}>
                    <Timeline.Header>
                      {href ? (
                        <a
                          href={href}
                          onClick={() => void feed.markRead({ ids: [item.id] })}
                        >
                          {item.title}
                        </a>
                      ) : (
                        <span>{item.title}</span>
                      )}
                      {!item.readAt && <Chip variant="info">New</Chip>}
                      <Timeline.Time dateTime={item.createdAt}>
                        {new Date(item.createdAt).toLocaleString()}
                      </Timeline.Time>
                    </Timeline.Header>
                    {item.body && <Timeline.Body>{item.body}</Timeline.Body>}
                    {!href && !item.readAt && (
                      <Actions>
                        <Button
                          size="sm"
                          onClick={() => void feed.markRead({ ids: [item.id] })}
                        >
                          Mark as read
                        </Button>
                      </Actions>
                    )}
                  </Timeline.Item>
                );
              })}
            </Timeline.Root>
          )}
          <NotificationSettings workspaceId={workspaceId} />
        </Stack>
      </Surface>
    </>
  );
}
