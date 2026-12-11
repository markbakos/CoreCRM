import { useCallback, useState } from "react";
import { z } from "zod";
import { useLoad } from "../../shared/hooks/useLoad";
import { apiRequest } from "../../shared/lib/apiRequest";
import { Button } from "../../shared/ui/Button";
import { Hint, StatusMessage } from "../../shared/ui/Notice";
import type { RecordType } from "./model";

const watchSchema = z.object({ watching: z.boolean(), watchers: z.number() });

/** Follow a record to hear when it changes, a task is added or someone writes on it. */
export function WatchToggle({
  workspaceId,
  record,
}: {
  workspaceId: string;
  record: { type: RecordType; id: string };
}) {
  const path = `/api/workspaces/${workspaceId}/records/${record.type}/${record.id}/watch`;
  const load = useCallback(
    (signal: AbortSignal) => apiRequest(path, watchSchema, { signal }),
    [path],
  );
  const { state, reload } = useLoad(load);
  const [error, setError] = useState("");
  const [isPending, setIsPending] = useState(false);
  if (state.status !== "ready") return null;
  const { watching } = state.value;
  return (
    <div className="watch-toggle">
      <Button
        aria-pressed={watching}
        disabled={isPending}
        onClick={async () => {
          setIsPending(true);
          setError("");
          try {
            await apiRequest(path, watchSchema.partial(), {
              method: "PUT",
              body: { watching: !watching },
            });
            reload();
          } catch (cause) {
            setError(
              cause instanceof Error ? cause.message : "Could not change this.",
            );
          } finally {
            setIsPending(false);
          }
        }}
      >
        {watching ? "Following" : "Follow"}
      </Button>
      <Hint>
        {watching
          ? "You hear about changes, tasks and notes on this record."
          : "Follow to hear about changes, tasks and notes on this record."}
      </Hint>
      {error && <StatusMessage role="alert">{error}</StatusMessage>}
    </div>
  );
}
