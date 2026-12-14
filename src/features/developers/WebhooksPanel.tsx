import { useCallback, useState } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { useLoad } from "../../shared/hooks/useLoad";
import { Button } from "../../shared/ui/Button";
import { Chip } from "../../shared/ui/Chip";
import { CheckboxGroup } from "../../shared/ui/CheckboxGroup";
import { CopyField } from "../../shared/ui/CopyField";
import { DataTable } from "../../shared/ui/DataTable";
import { EmptyState, ErrorState } from "../../shared/ui/EmptyState";
import { Form, FormField } from "../../shared/ui/FormField";
import { Hint, Notice, StatusMessage } from "../../shared/ui/Notice";
import { Actions, Section, Stack } from "../../shared/ui/Stack";
import { CheckboxField } from "../../shared/ui/ToolbarFields";
import { VisuallyHidden } from "../../shared/ui/VisuallyHidden";
import {
  createWebhook,
  deleteWebhook,
  listDeliveries,
  listWebhookEvents,
  listWebhooks,
  replayDelivery,
  sendTestEvent,
  setWebhookActive,
  type CreatedWebhook,
  type Webhook,
  type WebhookDelivery,
} from "./api";

const when = (value: string) => new Date(value).toLocaleString();
const deliveryVariant = {
  success: "success",
  failed: "danger",
  pending: "warning",
  cancelled: "neutral",
} as const;

/** Where CoreCRM tells other systems when something changes, with the log of what it sent. */
export function WebhooksPanel({ workspaceId }: { workspaceId: string }) {
  const load = useCallback(
    (signal: AbortSignal) => listWebhooks(workspaceId, signal),
    [workspaceId],
  );
  const hooks = useLoad(load);
  const [created, setCreated] = useState<CreatedWebhook | null>(null);
  const [logFor, setLogFor] = useState<Webhook | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      hooks.reload();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "That failed.");
    }
  }

  return (
    <Section aria-labelledby="webhooks-title">
      <h2 id="webhooks-title">Webhooks</h2>
      <Hint>
        CoreCRM sends a signed message to the address you choose whenever
        something changes, so other systems can react at once. Each message says
        what changed and which record; fetch the record through the API for its
        details.
      </Hint>
      {created && (
        <Stack gap="sm">
          <Notice variant="success">
            “{created.name}” is on. Copy the signing secret now: it is shown
            only once. Check each message's CoreCRM-Signature header with it to
            be sure CoreCRM sent it.
          </Notice>
          <CopyField label="Signing secret" value={created.secret} />
          <Actions>
            <Button onClick={() => setCreated(null)}>I have copied it</Button>
          </Actions>
        </Stack>
      )}
      {!created && (
        <NewWebhookForm
          workspaceId={workspaceId}
          onCreated={(hook) => {
            setCreated(hook);
            hooks.reload();
          }}
        />
      )}
      {error && <Notice variant="error">{error}</Notice>}
      {hooks.state.status === "loading" && (
        <StatusMessage>Loading webhooks…</StatusMessage>
      )}
      {hooks.state.status === "error" && (
        <ErrorState message={hooks.state.message} onRetry={hooks.reload} />
      )}
      {hooks.state.status === "ready" && (
        <DataTable
          caption="Webhooks"
          items={hooks.state.value}
          getId={(hook) => hook.id}
          empty={
            <EmptyState
              title="No webhooks yet"
              description="Add an address above to hear about changes as they happen."
            />
          }
          columns={[
            { id: "name", header: "Name", render: (hook) => hook.name },
            { id: "url", header: "Address", render: (hook) => hook.url },
            {
              id: "events",
              header: "Sends",
              render: (hook) =>
                hook.events.includes("*")
                  ? "Everything"
                  : `${hook.events.length} kinds of change`,
            },
            {
              id: "status",
              header: "Status",
              render: (hook) =>
                hook.active ? (
                  <Chip variant="success">On</Chip>
                ) : (
                  <>
                    <Chip variant="warning">Off</Chip>
                    {hook.disabledReason && <Hint>{hook.disabledReason}</Hint>}
                  </>
                ),
            },
            {
              id: "actions",
              header: <VisuallyHidden>Actions</VisuallyHidden>,
              render: (hook) => (
                <Actions>
                  <Button size="sm" onClick={() => setLogFor(hook)}>
                    Log<VisuallyHidden> for {hook.name}</VisuallyHidden>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() =>
                      void run(async () => {
                        await sendTestEvent(workspaceId, hook.id);
                        setLogFor(hook);
                      })
                    }
                  >
                    Send test<VisuallyHidden> to {hook.name}</VisuallyHidden>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() =>
                      void run(() =>
                        setWebhookActive(workspaceId, hook.id, !hook.active),
                      )
                    }
                  >
                    {hook.active ? "Switch off" : "Switch on"}
                    <VisuallyHidden> {hook.name}</VisuallyHidden>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      if (
                        window.confirm(
                          `Delete "${hook.name}"? Its log goes with it.`,
                        )
                      )
                        void run(async () => {
                          await deleteWebhook(workspaceId, hook.id);
                          setLogFor((open) =>
                            open?.id === hook.id ? null : open,
                          );
                        });
                    }}
                  >
                    Delete<VisuallyHidden> {hook.name}</VisuallyHidden>
                  </Button>
                </Actions>
              ),
            },
          ]}
        />
      )}
      {logFor && (
        <DeliveryLog
          key={logFor.id}
          workspaceId={workspaceId}
          webhook={logFor}
          onClose={() => setLogFor(null)}
        />
      )}
    </Section>
  );
}

function NewWebhookForm({
  workspaceId,
  onCreated,
}: {
  workspaceId: string;
  onCreated: (hook: CreatedWebhook) => void;
}) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [everything, setEverything] = useState(true);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();
  const loadEvents = useCallback(
    (signal: AbortSignal) => listWebhookEvents(workspaceId, signal),
    [workspaceId],
  );
  const events = useLoad(loadEvents);

  return (
    <Form
      aria-label="Add a webhook"
      onSubmit={async (event) => {
        event.preventDefault();
        setError(null);
        if (!everything && !chosen.size) {
          setError("Choose at least one kind of change, or send everything.");
          return;
        }
        await submit(async () => {
          try {
            onCreated(
              await createWebhook(workspaceId, {
                name: name.trim(),
                url: url.trim(),
                events: everything ? ["*"] : [...chosen],
              }),
            );
            setName("");
            setUrl("");
            return true;
          } catch (failure) {
            setError(
              failure instanceof Error ? failure.message : "Could not add it.",
            );
            return false;
          }
        });
      }}
    >
      <h3>Add a webhook</h3>
      <FormField label="Name" hint="What receives it, such as “Slack alerts”.">
        <input
          required
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </FormField>
      <FormField
        label="Address"
        hint="Must start with https:// and be reachable from the internet."
      >
        <input
          required
          type="url"
          inputMode="url"
          maxLength={2000}
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
      </FormField>
      <CheckboxField
        label="Send every kind of change"
        checked={everything}
        onChange={(event) => setEverything(event.target.checked)}
      />
      {!everything && events.state.status === "ready" && (
        <CheckboxGroup legend="Send these changes">
          {events.state.value.map((item) => (
            <CheckboxField
              key={item.id}
              label={item.label}
              checked={chosen.has(item.id)}
              onChange={(event) => {
                const next = new Set(chosen);
                if (event.target.checked) next.add(item.id);
                else next.delete(item.id);
                setChosen(next);
              }}
            />
          ))}
        </CheckboxGroup>
      )}
      {error && <Notice variant="error">{error}</Notice>}
      <Actions>
        <Button type="submit" variant="primary" disabled={isPending}>
          {isPending ? "Adding…" : "Add webhook"}
        </Button>
      </Actions>
    </Form>
  );
}

function DeliveryLog({
  workspaceId,
  webhook,
  onClose,
}: {
  workspaceId: string;
  webhook: Webhook;
  onClose: () => void;
}) {
  const load = useCallback(
    (signal: AbortSignal) => listDeliveries(workspaceId, webhook.id, signal),
    [workspaceId, webhook.id],
  );
  const log = useLoad(load);
  const [error, setError] = useState<string | null>(null);

  async function replay(delivery: WebhookDelivery) {
    setError(null);
    try {
      await replayDelivery(workspaceId, webhook.id, delivery.id);
      log.reload();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Could not resend.",
      );
    }
  }

  return (
    <Section aria-labelledby="deliveries-title">
      <h3 id="deliveries-title">Recent deliveries to {webhook.name}</h3>
      <Hint>
        Failed messages are tried again several times, with longer waits. Resend
        one after fixing the receiver.
      </Hint>
      <Actions>
        <Button size="sm" onClick={log.reload}>
          Refresh
        </Button>
        <Button size="sm" onClick={onClose}>
          Close log
        </Button>
      </Actions>
      {error && <Notice variant="error">{error}</Notice>}
      {log.state.status === "loading" && (
        <StatusMessage>Loading deliveries…</StatusMessage>
      )}
      {log.state.status === "error" && (
        <ErrorState message={log.state.message} onRetry={log.reload} />
      )}
      {log.state.status === "ready" && (
        <DataTable
          caption={`Deliveries to ${webhook.name}`}
          items={log.state.value}
          getId={(delivery) => delivery.id}
          empty={<EmptyState title="Nothing sent yet" />}
          columns={[
            { id: "at", header: "When", render: (d) => when(d.createdAt) },
            { id: "kind", header: "Change", render: (d) => d.kind },
            {
              id: "status",
              header: "Result",
              render: (d) => (
                <>
                  <Chip variant={deliveryVariant[d.status]}>{d.status}</Chip>
                  {d.error && <Hint>{d.error}</Hint>}
                </>
              ),
            },
            { id: "tries", header: "Tries", render: (d) => d.attempts },
            {
              id: "actions",
              header: <VisuallyHidden>Actions</VisuallyHidden>,
              render: (d) =>
                d.status === "pending" ? null : (
                  <Button size="sm" onClick={() => void replay(d)}>
                    Resend
                    <VisuallyHidden>
                      {" "}
                      {d.kind} from {when(d.createdAt)}
                    </VisuallyHidden>
                  </Button>
                ),
            },
          ]}
        />
      )}
    </Section>
  );
}
