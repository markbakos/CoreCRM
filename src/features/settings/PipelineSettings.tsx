import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { useUnsavedGuard } from "../../shared/hooks/useUnsavedGuard";
import { RequestError } from "../../shared/lib/apiRequest";
import { Button, IconButton } from "../../shared/ui/Button";
import { Form, FormField, FormRow } from "../../shared/ui/FormField";
import { isLocalMode } from "../../shared/lib/appMode";
import type { DealsApi, Pipeline, StageDraft } from "../deals";
import { Hint, Notice, StatusMessage } from "../../shared/ui/Notice";
import { Actions, Stack } from "../../shared/ui/Stack";
import { ControlList, ControlRow, FieldGroup } from "../../shared/ui/Panel";

type Row = StageDraft & { key: string };
const kinds = [
  { value: "open", label: "Open" },
  { value: "won", label: "Won" },
  { value: "lost", label: "Lost" },
] as const;

function toRows(pipeline: Pipeline): Row[] {
  return [...pipeline.stages]
    .sort((a, b) => a.position - b.position)
    .map((stage) => ({
      key: stage.id,
      id: stage.id,
      name: stage.name,
      kind: stage.kind,
    }));
}
const stalledText = (days: number | null) =>
  days === null ? "" : String(days);
function rowsFingerprint(name: string, rows: readonly Row[], stalled = "") {
  return JSON.stringify([
    name,
    rows.map(({ id, name, kind }) => [id, name, kind]),
    stalled,
  ]);
}

type PipelineSettingsProps = {
  api: DealsApi;
  pipelines: readonly Pipeline[];
  canEdit: boolean;
  onChanged: () => void;
};

export function PipelineSettings({
  api,
  pipelines,
  canEdit,
  onChanged,
}: PipelineSettingsProps) {
  const [selectedId, setSelectedId] = useState(pipelines[0]?.id ?? "");
  const pipeline =
    pipelines.find((item) => item.id === selectedId) ?? pipelines[0];
  if (!pipeline)
    return (
      <StatusMessage>
        No active pipeline. Create one below to start tracking deals.
      </StatusMessage>
    );
  return (
    <PipelineEditor
      key={`${pipeline.id}:${pipeline.version}`}
      api={api}
      pipeline={pipeline}
      pipelines={pipelines}
      canEdit={canEdit}
      onSelect={setSelectedId}
      onChanged={onChanged}
    />
  );
}

function PipelineEditor({
  api,
  pipeline,
  pipelines,
  canEdit,
  onSelect,
  onChanged,
}: Omit<PipelineSettingsProps, never> & {
  pipeline: Pipeline;
  onSelect: (id: string) => void;
}) {
  const initialRows = toRows(pipeline);
  const [name, setName] = useState(pipeline.name);
  const [rows, setRows] = useState<Row[]>(initialRows);
  const [error, setError] = useState<string | null>(null);
  const [hasConflict, setHasConflict] = useState(false);
  const [newName, setNewName] = useState("");
  const { isPending, submit } = useAsyncSubmit();
  const [stalled, setStalled] = useState(
    stalledText(pipeline.stalledAfterDays),
  );
  const isDirty =
    rowsFingerprint(name, rows, stalled) !==
    rowsFingerprint(
      pipeline.name,
      initialRows,
      stalledText(pipeline.stalledAfterDays),
    );
  useUnsavedGuard(isDirty, isPending);

  function move(index: number, by: -1 | 1) {
    const next = [...rows];
    const target = index + by;
    const [row] = next.splice(index, 1);
    if (!row || target < 0 || target > rows.length - 1) return;
    next.splice(target, 0, row);
    setRows(next);
  }
  function update(index: number, change: Partial<StageDraft>) {
    setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  }
  async function run(action: () => Promise<unknown>, success?: () => void) {
    setError(null);
    setHasConflict(false);
    return submit(async () => {
      try {
        await action();
        success?.();
        onChanged();
        return true;
      } catch (failure) {
        setError(
          failure instanceof Error ? failure.message : "Could not save.",
        );
        setHasConflict(
          failure instanceof RequestError && failure.status === 409,
        );
        return false;
      }
    });
  }
  const validation = !rows.length
    ? "Add at least one stage."
    : !rows.some((row) => row.kind === "open")
      ? "Keep at least one open stage."
      : rows.some((row) => !row.name.trim())
        ? "Every stage needs a name."
        : new Set(rows.map((row) => row.name.trim().toLowerCase())).size !==
            rows.length
          ? "Stage names must be different."
          : null;

  return (
    <Stack>
      <h2>Pipelines</h2>
      {pipelines.length > 1 && (
        <FormField label="Pipeline">
          <select
            disabled={isPending}
            value={pipeline.id}
            onChange={(event) => {
              if (!isDirty || window.confirm("Discard unsaved changes?"))
                onSelect(event.target.value);
            }}
          >
            {pipelines.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </FormField>
      )}
      <Form
        onSubmit={(event) => {
          event.preventDefault();
          if (validation) return setError(validation);
          void run(() =>
            api.updatePipeline(pipeline.id, {
              name: name.trim(),
              archivedAt: null,
              expectedVersion: pipeline.version,
              ...(isLocalMode
                ? {}
                : { stalledAfterDays: stalled ? Number(stalled) : null }),
              stages: rows.map(({ id, name, kind }) => ({
                ...(id ? { id } : {}),
                name: name.trim(),
                kind,
              })),
            }),
          );
        }}
      >
        <FormField label="Pipeline name">
          <input
            required
            maxLength={100}
            disabled={!canEdit || isPending}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </FormField>
        {!isLocalMode && (
          <FormField
            label="Flag deals with no activity after (days)"
            hint="Leave empty to turn off. The owner of an open deal with no activity for this long and no upcoming task is told once."
          >
            <input
              type="number"
              min={1}
              max={365}
              disabled={!canEdit || isPending}
              value={stalled}
              onChange={(event) => setStalled(event.target.value)}
            />
          </FormField>
        )}
        <FieldGroup legend="Stages, in order" disabled={!canEdit || isPending}>
          <ControlList isOrdered>
            {rows.map((row, index) => (
              <ControlRow key={row.key}>
                <input
                  aria-label={`Stage ${index + 1} name`}
                  required
                  maxLength={60}
                  value={row.name}
                  onChange={(event) =>
                    update(index, { name: event.target.value })
                  }
                />
                <select
                  aria-label={`Stage ${index + 1} type`}
                  value={row.kind}
                  onChange={(event) =>
                    update(index, {
                      kind: kinds.find(
                        (kind) => kind.value === event.target.value,
                      )?.value,
                    })
                  }
                >
                  {kinds.map((kind) => (
                    <option key={kind.value} value={kind.value}>
                      {kind.label}
                    </option>
                  ))}
                </select>
                <IconButton
                  aria-label={`Move ${row.name || `stage ${index + 1}`} up`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUp size={14} aria-hidden="true" />
                </IconButton>
                <IconButton
                  aria-label={`Move ${row.name || `stage ${index + 1}`} down`}
                  disabled={index === rows.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDown size={14} aria-hidden="true" />
                </IconButton>
                <IconButton
                  aria-label={`Remove ${row.name || `stage ${index + 1}`}`}
                  onClick={() => setRows(rows.filter((_, i) => i !== index))}
                >
                  <Trash2 size={14} aria-hidden="true" />
                </IconButton>
              </ControlRow>
            ))}
          </ControlList>
          <Button
            onClick={() =>
              setRows([
                ...rows,
                { key: crypto.randomUUID(), name: "", kind: "open" },
              ])
            }
          >
            <Plus size={14} aria-hidden="true" /> Add stage
          </Button>
          <Hint>
            Won and lost stages close a deal. A stage that still holds deals
            cannot be removed; move those deals first.
          </Hint>
        </FieldGroup>
        {error && <Notice variant="error">{error}</Notice>}
        {canEdit ? (
          <Actions>
            <Button
              variant="primary"
              type="submit"
              disabled={!isDirty || isPending}
            >
              {isPending ? "Saving…" : "Save pipeline"}
            </Button>
            <Button
              disabled={!isDirty || isPending}
              onClick={() => {
                setName(pipeline.name);
                setRows(toRows(pipeline));
                setError(null);
              }}
            >
              Discard changes
            </Button>
            {hasConflict && (
              <Button onClick={onChanged}>Load latest version</Button>
            )}
            {pipelines.length > 1 && (
              <Button
                disabled={isPending || isDirty}
                onClick={() => {
                  if (
                    window.confirm(
                      `Archive ${pipeline.name}? Its deals stay saved but it disappears from the pipeline view.`,
                    )
                  )
                    void run(
                      () =>
                        api.updatePipeline(pipeline.id, {
                          name: pipeline.name,
                          archivedAt: new Date().toISOString(),
                          expectedVersion: pipeline.version,
                          stages: toRows(pipeline).map(
                            ({ id, name, kind }) => ({
                              ...(id ? { id } : {}),
                              name,
                              kind,
                            }),
                          ),
                        }),
                      () => onSelect(""),
                    );
                }}
              >
                Archive pipeline
              </Button>
            )}
          </Actions>
        ) : (
          <Hint>Only workspace owners and admins can edit pipelines.</Hint>
        )}
      </Form>
      {canEdit && (
        <Form
          onSubmit={(event) => {
            event.preventDefault();
            if (!newName.trim()) return;
            void run(
              () => api.createPipeline(newName.trim()),
              () => setNewName(""),
            );
          }}
        >
          <FormRow>
            <FormField label="New pipeline name">
              <input
                maxLength={100}
                disabled={isPending}
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
              />
            </FormField>
            <Button type="submit" disabled={isPending || !newName.trim()}>
              Create pipeline
            </Button>
          </FormRow>
        </Form>
      )}
    </Stack>
  );
}
