import { useCallback, useState } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { useLoad } from "../../shared/hooks/useLoad";
import { Button } from "../../shared/ui/Button";
import { FormField } from "../../shared/ui/FormField";
import { Hint, Notice, StatusMessage } from "../../shared/ui/Notice";
import { Actions, Section } from "../../shared/ui/Stack";
import { createFeedLink, getFeed, removeFeedLink } from "./api";

/** A private link that puts your tasks and deal close dates into Google, Apple or Outlook calendar. */
export function CalendarFeed({ workspaceId }: { workspaceId: string }) {
  const load = useCallback(
    (signal: AbortSignal) => getFeed(workspaceId, signal),
    [workspaceId],
  );
  const feed = useLoad(load);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();
  const run = (action: () => Promise<void>) =>
    void submit(async () => {
      setError(null);
      try {
        await action();
      } catch (failure) {
        setError(
          failure instanceof Error ? failure.message : "Something went wrong.",
        );
      }
      feed.reload();
      return true;
    });
  return (
    <Section aria-labelledby="calendar-feed-title">
      <h2 id="calendar-feed-title">Use it in your calendar app</h2>
      <Hint>
        A private link that shows your tasks and the deals you own in Google,
        Apple or Outlook calendar. Anyone with the link can see them, so keep it
        to yourself; replacing it stops the old one working.
      </Hint>
      {feed.state.status === "loading" && (
        <StatusMessage>Loading…</StatusMessage>
      )}
      {error && <Notice variant="error">{error}</Notice>}
      {link && (
        <FormField
          label="Your calendar link"
          hint="Copy it now: it is shown only once. In your calendar app, choose to subscribe to a calendar by web address."
        >
          <input readOnly value={link} onFocus={(e) => e.target.select()} />
        </FormField>
      )}
      {feed.state.status === "ready" && (
        <Actions>
          <Button
            disabled={isPending}
            onClick={() =>
              run(async () => setLink((await createFeedLink(workspaceId)).url))
            }
          >
            {feed.state.value.enabled ? "Replace the link" : "Create a link"}
          </Button>
          {feed.state.value.enabled && (
            <Button
              disabled={isPending}
              onClick={() =>
                run(async () => {
                  await removeFeedLink(workspaceId);
                  setLink(null);
                })
              }
            >
              Turn the link off
            </Button>
          )}
        </Actions>
      )}
    </Section>
  );
}
