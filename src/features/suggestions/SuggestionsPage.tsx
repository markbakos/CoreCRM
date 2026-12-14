import { useCallback, useState } from "react";
import { Inbox } from "lucide-react";
import { useLoad } from "../../shared/hooks/useLoad";
import { Button } from "../../shared/ui/Button";
import { Chip } from "../../shared/ui/Chip";
import { DataTable } from "../../shared/ui/DataTable";
import { EmptyState, ErrorState } from "../../shared/ui/EmptyState";
import { Form, FormField } from "../../shared/ui/FormField";
import { Hint, Notice, StatusMessage } from "../../shared/ui/Notice";
import { PageHeading } from "../../shared/ui/PageHeading";
import { Panel } from "../../shared/ui/Panel";
import { Actions, Stack } from "../../shared/ui/Stack";
import { Surface } from "../../shared/ui/Surface";
import { VisuallyHidden } from "../../shared/ui/VisuallyHidden";
import {
  approveSuggestion,
  editSuggestion,
  listSuggestions,
  rejectSuggestion,
  type Suggestion,
} from "./api";
import { changesOf, fieldLabel } from "./describe";

type Mode = "pending" | "decided";

const statusChip = {
  pending: { label: "Waiting", variant: "info" },
  applied: { label: "Approved", variant: "success" },
  failed: { label: "Could not be made", variant: "danger" },
  rejected: { label: "Rejected", variant: "neutral" },
} as const;

/** Changes that keys needing approval asked for. Nothing happens until someone approves it here. */
export function SuggestionsPage({
  workspaceId,
  onDecided,
}: {
  workspaceId: string;
  onDecided: () => void;
}) {
  const [mode, setMode] = useState<Mode>("pending");
  const load = useCallback(
    (signal: AbortSignal) => listSuggestions(workspaceId, mode, signal),
    [workspaceId, mode],
  );
  const { state, reload } = useLoad(load);
  const handleDecided = () => {
    reload();
    onDecided();
  };
  return (
    <>
      <PageHeading
        title="Suggestions"
        icon={<Inbox size={18} aria-hidden="true" />}
        count={
          state.status === "ready" && mode === "pending" && state.value.length
            ? `${state.value.length} waiting`
            : undefined
        }
      >
        <Button
          aria-pressed={mode === "pending"}
          onClick={() => setMode("pending")}
        >
          Waiting
        </Button>
        <Button
          aria-pressed={mode === "decided"}
          onClick={() => setMode("decided")}
        >
          Decided
        </Button>
      </PageHeading>
      <Surface measure="form">
        <Stack gap="lg">
          <Hint>
            Keys set to need approval save what they want to change here instead
            of changing it. Approving makes the change, as that key.
          </Hint>
          {state.status === "loading" && (
            <StatusMessage>Loading suggestions…</StatusMessage>
          )}
          {state.status === "error" && (
            <ErrorState message={state.message} onRetry={reload} />
          )}
          {state.status === "ready" && state.value.length === 0 && (
            <EmptyState
              title={
                mode === "pending" ? "Nothing waiting" : "Nothing decided yet"
              }
              description={
                mode === "pending"
                  ? "When a key that needs approval asks for a change, it shows up here."
                  : "Approved and rejected suggestions are kept for 90 days."
              }
            />
          )}
          {state.status === "ready" &&
            state.value.map((suggestion) => (
              <SuggestionCard
                key={suggestion.id}
                workspaceId={workspaceId}
                suggestion={suggestion}
                onDecided={handleDecided}
              />
            ))}
        </Stack>
      </Surface>
    </>
  );
}

function SuggestionCard({
  workspaceId,
  suggestion,
  onDecided,
}: {
  workspaceId: string;
  suggestion: Suggestion;
  onDecided: () => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changes = changesOf(suggestion);
  const status = statusChip[suggestion.status];

  async function run(action: () => Promise<unknown>) {
    setIsBusy(true);
    setError(null);
    try {
      await action();
      onDecided();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "That did not work.",
      );
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <Panel
      role="group"
      aria-label={`${suggestion.summary}, asked by ${suggestion.keyName}`}
    >
      <Stack gap="sm">
        <h2>{suggestion.summary}</h2>
        <p>
          Asked by key “{suggestion.keyName}” on{" "}
          {new Date(suggestion.createdAt).toLocaleString()}{" "}
          <Chip variant={status.variant}>{status.label}</Chip>
        </p>
        {changes.length > 0 && (
          <DataTable
            caption="What would change"
            empty={null}
            items={changes}
            getId={(change) => change.field}
            columns={[
              {
                id: "field",
                header: "Field",
                render: (change) => change.label,
              },
              {
                id: "before",
                header: "Now",
                render: (change) => change.before ?? "Not shown",
              },
              {
                id: "after",
                header: "Becomes",
                render: (change) => change.after,
              },
            ]}
          />
        )}
        {changes.length === 0 && (
          <Hint>
            This change has no fields to show; approving carries it out as
            asked.
          </Hint>
        )}
        {suggestion.status === "failed" && suggestion.error && (
          <Notice variant="error">{suggestion.error}</Notice>
        )}
        {suggestion.status !== "pending" && (
          <Hint>
            {suggestion.decidedByName ?? "Someone"} decided on{" "}
            {suggestion.decidedAt
              ? new Date(suggestion.decidedAt).toLocaleString()
              : ""}
            {suggestion.rejectReason ? `: ${suggestion.rejectReason}` : "."}
          </Hint>
        )}
        {error && <Notice variant="error">{error}</Notice>}
        {suggestion.status === "pending" && isEditing && (
          <EditForm
            suggestion={suggestion}
            isBusy={isBusy}
            onCancel={() => setIsEditing(false)}
            onSave={(body) =>
              run(async () => {
                await editSuggestion(workspaceId, suggestion.id, body);
                setIsEditing(false);
              })
            }
          />
        )}
        {suggestion.status === "pending" && isRejecting && (
          <RejectForm
            isBusy={isBusy}
            onCancel={() => setIsRejecting(false)}
            onReject={(reason) =>
              run(() => rejectSuggestion(workspaceId, suggestion.id, reason))
            }
          />
        )}
        {suggestion.status === "pending" && !isEditing && !isRejecting && (
          <Actions>
            <Button
              variant="primary"
              disabled={isBusy}
              onClick={() =>
                void run(() => approveSuggestion(workspaceId, suggestion.id))
              }
            >
              Approve
              <VisuallyHidden> {suggestion.summary}</VisuallyHidden>
            </Button>
            {editableFields(suggestion).length > 0 && (
              <Button disabled={isBusy} onClick={() => setIsEditing(true)}>
                Edit first
              </Button>
            )}
            <Button disabled={isBusy} onClick={() => setIsRejecting(true)}>
              Reject
              <VisuallyHidden> {suggestion.summary}</VisuallyHidden>
            </Button>
          </Actions>
        )}
      </Stack>
    </Panel>
  );
}

/** Plain text and number fields can be corrected here; ids and structured values are shown but not edited. */
const editableFields = (suggestion: Suggestion) =>
  Object.entries(suggestion.body ?? {})
    .filter(
      ([field, value]) =>
        field !== "expectedVersion" &&
        (typeof value === "number" ||
          (typeof value === "string" && !suggestion.names[value])),
    )
    .map(([field]) => field);

function EditForm({
  suggestion,
  isBusy,
  onSave,
  onCancel,
}: {
  suggestion: Suggestion;
  isBusy: boolean;
  onSave: (body: Record<string, unknown>) => void;
  onCancel: () => void;
}) {
  const fields = editableFields(suggestion);
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      fields.map((field) => [field, String(suggestion.body?.[field] ?? "")]),
    ),
  );
  return (
    <Form
      aria-label="Edit the suggestion"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({
          ...suggestion.body,
          ...Object.fromEntries(
            fields.map((field) => [
              field,
              typeof suggestion.body?.[field] === "number"
                ? Number(draft[field])
                : draft[field],
            ]),
          ),
        });
      }}
    >
      {fields.map((field) => (
        <FormField key={field} label={fieldLabel(field)}>
          <input
            value={draft[field] ?? ""}
            onChange={(event) =>
              setDraft({ ...draft, [field]: event.target.value })
            }
          />
        </FormField>
      ))}
      <Actions>
        <Button type="submit" variant="primary" disabled={isBusy}>
          Save changes
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </Actions>
    </Form>
  );
}

function RejectForm({
  isBusy,
  onReject,
  onCancel,
}: {
  isBusy: boolean;
  onReject: (reason: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <Form
      aria-label="Reject the suggestion"
      onSubmit={(event) => {
        event.preventDefault();
        onReject(reason.trim());
      }}
    >
      <FormField label="Reason" hint="Optional. It is kept with the decision.">
        <input
          maxLength={300}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </FormField>
      <Actions>
        <Button type="submit" variant="primary" disabled={isBusy}>
          Reject
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </Actions>
    </Form>
  );
}
