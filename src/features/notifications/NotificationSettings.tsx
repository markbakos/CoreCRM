import { useCallback, useEffect, useState } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { useLoad } from "../../shared/hooks/useLoad";
import { Button } from "../../shared/ui/Button";
import { CheckboxGroup } from "../../shared/ui/CheckboxGroup";
import { ErrorState } from "../../shared/ui/EmptyState";
import { Form, FormField, FormPair } from "../../shared/ui/FormField";
import { Hint, Notice, StatusMessage } from "../../shared/ui/Notice";
import { Actions, Section } from "../../shared/ui/Stack";
import { CheckboxField } from "../../shared/ui/ToolbarFields";
import {
  getSettings,
  saveSettings,
  type NotificationKind,
  type NotificationSettings as Settings,
} from "./api";
import { disablePush, enablePush, isSubscribed, pushSupport } from "./push";

const kindLabels: Record<NotificationKind, string> = {
  task_due: "A task is due",
  task_assigned: "Someone gives me a task",
  mentioned: "Someone mentions me",
  stalled_deal: "A deal of mine has gone quiet",
  invitation_accepted: "Someone I invited joins",
  watched: "A record I follow changes",
};
type Channel = "inApp" | "email" | "push";
const channels: { id: Channel; legend: string }[] = [
  { id: "inApp", legend: "In CoreCRM" },
  { id: "email", legend: "By email (when email is set up)" },
  { id: "push", legend: "On this and other devices" },
];

const zones = (() => {
  try {
    return Intl.supportedValuesOf("timeZone");
  } catch {
    return [];
  }
})();

/** What each person is told about, where, and when they would rather not be disturbed. */
export function NotificationSettings({ workspaceId }: { workspaceId: string }) {
  const load = useCallback(
    (signal: AbortSignal) => getSettings(workspaceId, signal),
    [workspaceId],
  );
  const settings = useLoad(load);
  return (
    <Section aria-labelledby="notification-settings-title">
      <h2 id="notification-settings-title">Notification settings</h2>
      {settings.state.status === "loading" && (
        <StatusMessage>Loading…</StatusMessage>
      )}
      {settings.state.status === "error" && (
        <ErrorState
          message={settings.state.message}
          onRetry={settings.reload}
        />
      )}
      {settings.state.status === "ready" && (
        <SettingsForm
          key={JSON.stringify(settings.state.value)}
          workspaceId={workspaceId}
          saved={settings.state.value}
          onSaved={settings.reload}
        />
      )}
    </Section>
  );
}

function SettingsForm({
  workspaceId,
  saved,
  onSaved,
}: {
  workspaceId: string;
  saved: Settings;
  onSaved: () => void;
}) {
  const [prefs, setPrefs] = useState(saved.prefs);
  const [quiet, setQuiet] = useState(saved.quietStart !== null);
  const [quietStart, setQuietStart] = useState(saved.quietStart ?? "22:00");
  const [quietEnd, setQuietEnd] = useState(saved.quietEnd ?? "07:00");
  const [digest, setDigest] = useState(saved.digestEnabled);
  const [digestTime, setDigestTime] = useState(saved.digestTime);
  const [timeZone, setTimeZone] = useState(saved.timeZone ?? "");
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();

  const toggle = (kind: NotificationKind, channel: Channel, value: boolean) =>
    setPrefs((current) =>
      current.map((pref) =>
        pref.kind === kind ? { ...pref, [channel]: value } : pref,
      ),
    );

  return (
    <Form
      onSubmit={async (event) => {
        event.preventDefault();
        setError(null);
        const done = await submit(async () => {
          try {
            await saveSettings(workspaceId, {
              prefs,
              quietStart: quiet ? quietStart : null,
              quietEnd: quiet ? quietEnd : null,
              digestEnabled: digest,
              digestTime,
              timeZone: timeZone || null,
            });
            return true;
          } catch (failure) {
            setError(
              failure instanceof Error ? failure.message : "Could not save.",
            );
            return false;
          }
        });
        if (done) onSaved();
      }}
    >
      {channels.map((channel) => (
        <CheckboxGroup key={channel.id} legend={channel.legend}>
          {prefs.map((pref) => (
            <CheckboxField
              key={pref.kind}
              label={kindLabels[pref.kind]}
              checked={pref[channel.id]}
              onChange={(event) =>
                toggle(pref.kind, channel.id, event.target.checked)
              }
            />
          ))}
        </CheckboxGroup>
      ))}
      <PushDevice />
      <CheckboxField
        label="Hold emails and push during quiet hours"
        checked={quiet}
        onChange={(event) => setQuiet(event.target.checked)}
      />
      {quiet && (
        <FormPair>
          <FormField label="Quiet from">
            <input
              type="time"
              required
              value={quietStart}
              onChange={(event) => setQuietStart(event.target.value)}
            />
          </FormField>
          <FormField label="Quiet until">
            <input
              type="time"
              required
              value={quietEnd}
              onChange={(event) => setQuietEnd(event.target.value)}
            />
          </FormField>
        </FormPair>
      )}
      <CheckboxField
        label="Email me a morning summary of what is overdue, due today and quiet"
        checked={digest}
        onChange={(event) => setDigest(event.target.checked)}
      />
      {digest && (
        <FormField
          label="Send it at"
          hint="Nothing is sent on days with nothing to report."
        >
          <input
            type="time"
            required
            value={digestTime}
            onChange={(event) => setDigestTime(event.target.value)}
          />
        </FormField>
      )}
      <FormField
        label="My time zone"
        hint="Used for quiet hours, reminders and the summary. Leave on the workspace's time zone unless yours differs."
      >
        <select
          value={timeZone}
          onChange={(event) => setTimeZone(event.target.value)}
        >
          <option value="">Same as the workspace</option>
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </select>
      </FormField>
      {error && <Notice variant="error">{error}</Notice>}
      <Actions>
        <Button variant="primary" type="submit" disabled={isPending}>
          {isPending ? "Saving…" : "Save notification settings"}
        </Button>
      </Actions>
    </Form>
  );
}

/** Turning push on or off is per device, so it is a separate action rather than part of the saved form. */
function PushDevice() {
  const support = pushSupport();
  const [isOn, setIsOn] = useState<boolean | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();
  useEffect(() => {
    let isCurrent = true;
    void isSubscribed().then((value) => {
      if (isCurrent) setIsOn(value);
    });
    return () => {
      isCurrent = false;
    };
  }, []);
  if (!support.supported) return <Hint>{support.reason}</Hint>;
  return (
    <>
      {message && <Notice variant="warning">{message}</Notice>}
      <Actions>
        <Button
          disabled={isPending || isOn === null}
          onClick={() =>
            void submit(async () => {
              setMessage(null);
              try {
                if (isOn) await disablePush();
                else await enablePush();
                setIsOn(!isOn);
              } catch (failure) {
                setMessage(
                  failure instanceof Error
                    ? failure.message
                    : "Could not change push on this device.",
                );
              }
              return true;
            })
          }
        >
          {isOn
            ? "Stop push notifications on this device"
            : "Allow push notifications on this device"}
        </Button>
      </Actions>
    </>
  );
}
