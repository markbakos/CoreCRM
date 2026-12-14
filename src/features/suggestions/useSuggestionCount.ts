import { useCallback, useEffect } from "react";
import { useLoad } from "../../shared/hooks/useLoad";
import { countSuggestions } from "./api";

/** How many suggestions wait for a decision, refreshed when the tab is shown again and every minute. */
export function useSuggestionCount(workspaceId: string, isEnabled: boolean) {
  const load = useCallback(
    (signal: AbortSignal) => countSuggestions(workspaceId, signal),
    [workspaceId],
  );
  const { state, reload } = useLoad(load, { isEnabled });
  useEffect(() => {
    if (!isEnabled) return;
    const timer = window.setInterval(reload, 60_000);
    const handleVisible = () => {
      if (document.visibilityState === "visible") reload();
    };
    document.addEventListener("visibilitychange", handleVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, [isEnabled, reload]);
  return { pending: state.status === "ready" ? state.value : 0, reload };
}
