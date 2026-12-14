import { useCallback, useState } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { useLoad } from "../../shared/hooks/useLoad";
import { Button } from "../../shared/ui/Button";
import { Form, FormField } from "../../shared/ui/FormField";
import { CheckboxField } from "../../shared/ui/ToolbarFields";
import { CheckboxGrid } from "../../shared/ui/CheckboxGrid";
import { Chip } from "../../shared/ui/Chip";
import { CodeBlock } from "../../shared/ui/CodeBlock";
import { CopyField } from "../../shared/ui/CopyField";
import { DataTable } from "../../shared/ui/DataTable";
import { EmptyState, ErrorState } from "../../shared/ui/EmptyState";
import { Hint, Notice, StatusMessage } from "../../shared/ui/Notice";
import { Actions, Section, Stack } from "../../shared/ui/Stack";
import { VisuallyHidden } from "../../shared/ui/VisuallyHidden";
import { assistantSetups } from "./mcp";
import {
  createApiKey,
  listApiKeys,
  revokeApiKey,
  type ApiKey,
  type CreatedApiKey,
} from "./api";
import {
  describeAccess,
  editableResources,
  scopesFor,
  scopesFromGrid,
  type AccessPreset,
} from "./scopes";

const day = (value: string) => new Date(value).toLocaleDateString();
const expiryChoices = [
  { label: "30 days", days: 30 },
  { label: "90 days", days: 90 },
  { label: "1 year", days: 365 },
  { label: "Never", days: null },
] as const;

function statusOf(key: ApiKey) {
  if (key.revokedAt) return { label: "Revoked", variant: "neutral" as const };
  if (key.expiresAt && new Date(key.expiresAt).getTime() <= Date.now())
    return { label: "Expired", variant: "warning" as const };
  return { label: "Active", variant: "success" as const };
}

/** Keys that let other programs read and change this workspace's data, as the person who made them. */
export function ApiKeysPanel({ workspaceId }: { workspaceId: string }) {
  const load = useCallback(
    (signal: AbortSignal) => listApiKeys(workspaceId, signal),
    [workspaceId],
  );
  const keys = useLoad(load);
  const [created, setCreated] = useState<CreatedApiKey | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function revoke(key: ApiKey) {
    if (
      !window.confirm(
        `Revoke "${key.name}"? Anything using it stops working at once.`,
      )
    )
      return;
    setError(null);
    try {
      await revokeApiKey(workspaceId, key.id);
      keys.reload();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Could not revoke.",
      );
    }
  }

  return (
    <Section aria-labelledby="keys-title">
      <h2 id="keys-title">API keys</h2>
      <Hint>
        A key lets another program read or change this workspace's data. It acts
        as you, never with more access than you have, and every change it makes
        shows in the timeline.
      </Hint>
      {created && (
        <NewKeyResult
          created={created}
          workspaceId={workspaceId}
          onDone={() => setCreated(null)}
        />
      )}
      {!created && (
        <NewKeyForm
          workspaceId={workspaceId}
          onCreated={(key) => {
            setCreated(key);
            keys.reload();
          }}
        />
      )}
      {error && <Notice variant="error">{error}</Notice>}
      {keys.state.status === "loading" && (
        <StatusMessage>Loading keys…</StatusMessage>
      )}
      {keys.state.status === "error" && (
        <ErrorState message={keys.state.message} onRetry={keys.reload} />
      )}
      {keys.state.status === "ready" && (
        <DataTable
          caption="API keys"
          items={keys.state.value}
          getId={(key) => key.id}
          empty={
            <EmptyState
              title="No keys yet"
              description="Make one above to connect a script, an automation or an assistant."
            />
          }
          columns={[
            {
              id: "name",
              header: "Name",
              render: (key) => (
                <>
                  {key.name} <Hint>{key.prefix}…</Hint>
                </>
              ),
            },
            {
              id: "access",
              header: "Access",
              render: (key) =>
                `${describeAccess(key.scopes)}, as ${key.roleCeiling === "admin" ? "an admin" : "a member"} at most${key.approvalMode ? "; changes need approval" : ""}`,
            },
            {
              id: "expires",
              header: "Expires",
              render: (key) => (key.expiresAt ? day(key.expiresAt) : "Never"),
            },
            {
              id: "used",
              header: "Last used",
              render: (key) => (key.lastUsedAt ? day(key.lastUsedAt) : "Never"),
            },
            {
              id: "status",
              header: "Status",
              render: (key) => {
                const status = statusOf(key);
                return <Chip variant={status.variant}>{status.label}</Chip>;
              },
            },
            {
              id: "actions",
              header: <VisuallyHidden>Actions</VisuallyHidden>,
              render: (key) =>
                statusOf(key).label === "Active" ? (
                  <Button size="sm" onClick={() => void revoke(key)}>
                    Revoke
                    <VisuallyHidden> {key.name}</VisuallyHidden>
                  </Button>
                ) : null,
            },
          ]}
        />
      )}
    </Section>
  );
}

function NewKeyForm({
  workspaceId,
  onCreated,
}: {
  workspaceId: string;
  onCreated: (key: CreatedApiKey) => void;
}) {
  const [name, setName] = useState("");
  const [preset, setPreset] = useState<AccessPreset>("read");
  const [cells, setCells] = useState<ReadonlySet<string>>(new Set());
  const [includeReference, setIncludeReference] = useState(true);
  const [ceiling, setCeiling] = useState<"member" | "admin">("member");
  const [days, setDays] = useState<number | null>(365);
  const [needsApproval, setNeedsApproval] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();

  const scopes =
    preset === "custom"
      ? scopesFromGrid(cells, includeReference)
      : scopesFor(preset);

  return (
    <Form
      aria-label="Make an API key"
      onSubmit={async (event) => {
        event.preventDefault();
        setError(null);
        if (!scopes.length || (preset === "custom" && !cells.size)) {
          setError("Choose at least one thing the key may do.");
          return;
        }
        await submit(async () => {
          try {
            onCreated(
              await createApiKey(workspaceId, {
                name: name.trim(),
                scopes,
                roleCeiling: ceiling,
                expiresInDays: days,
                approvalMode: needsApproval,
              }),
            );
            setName("");
            return true;
          } catch (failure) {
            setError(
              failure instanceof Error
                ? failure.message
                : "Could not make the key.",
            );
            return false;
          }
        });
      }}
    >
      <h3>Make a key</h3>
      <FormField
        label="Name"
        hint="What it is for, such as “Zapier” or “Nightly report”."
      >
        <input
          required
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </FormField>
      <FormField label="Access">
        <select
          value={preset}
          onChange={(event) => setPreset(event.target.value as AccessPreset)}
        >
          <option value="read">Read only</option>
          <option value="write">Read and write</option>
          <option value="custom">Choose by kind of data…</option>
        </select>
      </FormField>
      {preset === "custom" && (
        <>
          <CheckboxGrid
            caption="What the key may do"
            rows={editableResources}
            columns={[
              { id: "read", label: "Read" },
              { id: "write", label: "Write" },
            ]}
            selected={cells}
            onChange={setCells}
          />
          <CheckboxField
            label="Also read pipelines, custom fields, saved views and activity"
            checked={includeReference}
            onChange={(event) => setIncludeReference(event.target.checked)}
          />
        </>
      )}
      <FormField
        label="Acts as at most"
        hint="A key can never do more than you can. Choose Member to keep it away from settings even if you are an admin."
      >
        <select
          value={ceiling}
          onChange={(event) =>
            setCeiling(event.target.value as "member" | "admin")
          }
        >
          <option value="member">A member</option>
          <option value="admin">An admin</option>
        </select>
      </FormField>
      {preset !== "read" && (
        <CheckboxField
          label="A person approves its changes first"
          checked={needsApproval}
          onChange={(event) => setNeedsApproval(event.target.checked)}
        />
      )}
      <FormField label="Expires after">
        <select
          value={days === null ? "never" : String(days)}
          onChange={(event) =>
            setDays(
              event.target.value === "never"
                ? null
                : Number(event.target.value),
            )
          }
        >
          {expiryChoices.map((choice) => (
            <option
              key={choice.label}
              value={choice.days === null ? "never" : String(choice.days)}
            >
              {choice.label}
            </option>
          ))}
        </select>
      </FormField>
      {error && <Notice variant="error">{error}</Notice>}
      <Actions>
        <Button type="submit" variant="primary" disabled={isPending}>
          {isPending ? "Making key…" : "Make key"}
        </Button>
      </Actions>
    </Form>
  );
}

function NewKeyResult({
  created,
  workspaceId,
  onDone,
}: {
  created: CreatedApiKey;
  workspaceId: string;
  onDone: () => void;
}) {
  const url = `${window.location.origin}/api/v1/workspaces/${workspaceId}/whoami`;
  return (
    <Stack gap="sm">
      <Notice variant="success">
        “{created.name}” is ready. Copy the key now: it is shown only once, and
        CoreCRM keeps only a fingerprint of it.
      </Notice>
      <CopyField label="API key" value={created.key} />
      <CodeBlock
        title="Try it from a terminal"
        code={`export CRM_KEY='${created.key}'\ncurl -H "Authorization: Bearer $CRM_KEY" ${url}`}
      />
      <CodeBlock
        title="Claude Code"
        code={assistantSetups(window.location.origin, created.key)[0]!.code}
      />
      <Hint>
        Keep it in a secret store, not in code or chat. If it leaks, revoke it
        below and make another.
      </Hint>
      <Actions>
        <Button onClick={onDone}>I have copied it</Button>
      </Actions>
    </Stack>
  );
}
