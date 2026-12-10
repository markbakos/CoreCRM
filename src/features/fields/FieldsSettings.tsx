import { useCallback, useState } from "react";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { useLoad } from "../../shared/hooks/useLoad";
import { Button, IconButton } from "../../shared/ui/Button";
import { Chip } from "../../shared/ui/Chip";
import { EmptyState, ErrorState } from "../../shared/ui/EmptyState";
import { Hint, Notice, StatusMessage } from "../../shared/ui/Notice";
import { Actions, Section, Stack } from "../../shared/ui/Stack";
import { InlineField } from "../../shared/ui/ToolbarFields";
import { DataTable } from "../../shared/ui/DataTable";
import {
  createField,
  getFields,
  reorderFields,
  updateField,
  type FieldInput,
} from "./api";
import { FieldEditor } from "./FieldEditor";
import {
  entities,
  entityLabels,
  fieldTypeLabels,
  type CustomField,
  type Entity,
} from "./model";

type FieldsSettingsProps = {
  workspaceId: string;
  defaultCurrency: string;
  canEdit: boolean;
};

/** Where admins decide which extra information the workspace keeps on companies, contacts and deals. */
export function FieldsSettings({
  workspaceId,
  defaultCurrency,
  canEdit,
}: FieldsSettingsProps) {
  const [entity, setEntity] = useState<Entity>("company");
  const [editing, setEditing] = useState<CustomField | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    (signal: AbortSignal) =>
      getFields(workspaceId, { entity, includeArchived: true }, signal),
    [workspaceId, entity],
  );
  const { state, reload } = useLoad(load);

  async function act(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save.");
    }
  }
  const active =
    state.status === "ready" ? state.value.filter((f) => !f.archivedAt) : [];

  function move(field: CustomField, by: -1 | 1) {
    const ids = active.map((item) => item.id);
    const from = ids.indexOf(field.id);
    const to = from + by;
    if (to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    void act(() => reorderFields(workspaceId, entity, ids));
  }

  async function save(input: FieldInput) {
    if (editing === "new") await createField(workspaceId, entity, input);
    else if (editing) await updateField(workspaceId, editing, input);
    reload();
  }

  return (
    <Section aria-labelledby="fields-title">
      <h2 id="fields-title">Custom fields</h2>
      <Hint>
        Add the details your business tracks. Fields appear in the record
        editor, can be used as filters, columns and import columns, and are
        included in exports.
      </Hint>
      <Actions>
        <InlineField label="Fields of">
          <select
            value={entity}
            onChange={(event) => setEntity(event.target.value as Entity)}
          >
            {entities.map((item) => (
              <option key={item} value={item}>
                {entityLabels[item]}
              </option>
            ))}
          </select>
        </InlineField>
        {canEdit && (
          <Button variant="primary" onClick={() => setEditing("new")}>
            <Plus size={16} aria-hidden="true" />
            New field
          </Button>
        )}
      </Actions>
      {!canEdit && (
        <Notice variant="info">Only admins can change fields.</Notice>
      )}
      {error && <Notice variant="error">{error}</Notice>}
      {state.status === "loading" && (
        <StatusMessage>Loading fields…</StatusMessage>
      )}
      {state.status === "error" && (
        <ErrorState message={state.message} onRetry={reload} />
      )}
      {state.status === "ready" && (
        <Stack gap="sm">
          <DataTable
            caption={`${active.length} active ${active.length === 1 ? "field" : "fields"} for ${entityLabels[entity].toLowerCase()}`}
            items={state.value}
            getId={(field) => field.id}
            empty={
              <EmptyState title="No custom fields yet">
                {canEdit && (
                  <Button onClick={() => setEditing("new")}>New field</Button>
                )}
              </EmptyState>
            }
            columns={[
              {
                id: "label",
                header: "Field",
                render: (field) => (
                  <>
                    {field.label}{" "}
                    {field.required && <Chip variant="info">Required</Chip>}{" "}
                    {field.pinned && <Chip>Pinned</Chip>}{" "}
                    {field.archivedAt && (
                      <Chip variant="warning">Archived</Chip>
                    )}
                  </>
                ),
              },
              {
                id: "type",
                header: "Type",
                render: (field) => fieldTypeLabels[field.type],
              },
              {
                id: "actions",
                header: "Actions",
                render: (field) =>
                  canEdit && (
                    <Actions>
                      {!field.archivedAt && (
                        <>
                          <IconButton
                            size="sm"
                            aria-label={`Move ${field.label} up`}
                            disabled={active[0]?.id === field.id}
                            onClick={() => move(field, -1)}
                          >
                            <ArrowUp size={16} aria-hidden="true" />
                          </IconButton>
                          <IconButton
                            size="sm"
                            aria-label={`Move ${field.label} down`}
                            disabled={
                              active[active.length - 1]?.id === field.id
                            }
                            onClick={() => move(field, 1)}
                          >
                            <ArrowDown size={16} aria-hidden="true" />
                          </IconButton>
                        </>
                      )}
                      <Button size="sm" onClick={() => setEditing(field)}>
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        onClick={() =>
                          void act(() =>
                            updateField(workspaceId, field, {
                              archivedAt: field.archivedAt
                                ? null
                                : new Date().toISOString(),
                            }),
                          )
                        }
                      >
                        {field.archivedAt ? "Restore" : "Archive"}
                      </Button>
                    </Actions>
                  ),
              },
            ]}
          />
          <Hint>
            Archiving hides a field but keeps its values, and restoring brings
            them back.
          </Hint>
        </Stack>
      )}
      {editing && (
        <FieldEditor
          key={editing === "new" ? "new" : `${editing.id}:${editing.version}`}
          field={editing === "new" ? null : editing}
          entityLabel={entityLabels[entity]}
          defaultCurrency={defaultCurrency}
          onSave={save}
          onClose={() => setEditing(null)}
        />
      )}
    </Section>
  );
}
