import { useCallback, useEffect } from "react";
import { useLoad } from "../../shared/hooks/useLoad";
import { getFeed, markRead, streamUrl } from "./api";

/**
 * The person's inbox for a workspace, kept current: the server says when something arrived and the list is
 * fetched again, also when the tab becomes visible again. Without a live connection it still loads once.
 */
export function useNotificationFeed(workspaceId: string, isEnabled = true) {
  const load = useCallback(
    (signal: AbortSignal) => getFeed(workspaceId, signal),
    [workspaceId],
  );
  const { state, reload } = useLoad(load, { isEnabled });

  useEffect(() => {
    if (!isEnabled) return;
    const source = new EventSource(streamUrl(workspaceId));
    source.addEventListener("notify", reload);
    const handleVisible = () => {
      if (document.visibilityState === "visible") reload();
    };
    document.addEventListener("visibilitychange", handleVisible);
    return () => {
      source.close();
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, [workspaceId, isEnabled, reload]);

  const read = useCallback(
    async (selection: { ids: string[] } | { all: true }) => {
      await markRead(workspaceId, selection);
      reload();
    },
    [workspaceId, reload],
  );

  return { state, reload, markRead: read };
}
export type NotificationFeed = ReturnType<typeof useNotificationFeed>;
