import { useCallback, useState } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { useLoad } from "../../shared/hooks/useLoad";
import { Button } from "../../shared/ui/Button";
import { DataTable } from "../../shared/ui/DataTable";
import { EmptyState, ErrorState } from "../../shared/ui/EmptyState";
import {
  EditorContent,
  EditorDialog,
  EditorFooter,
} from "../../shared/ui/EditorDialog";
import { FormField } from "../../shared/ui/FormField";
import { Hint, Notice, StatusMessage } from "../../shared/ui/Notice";
import { Actions, Section } from "../../shared/ui/Stack";
import { deleteTag, getTags, updateTag } from "./api";
import { choiceColors, type Tag } from "./model";

type TagWithUses = Tag & { uses: number };
type Editing =
  { kind: "edit"; tag: TagWithUses } | { kind: "merge"; tag: TagWithUses };

/** Admins keep the workspace's tags tidy: rename, recolour, merge two into one, or delete. */
export function TagsSettings({
  workspaceId,
  canEdit,
}: {
  workspaceId: string;
  canEdit: boolean;
}) {
  const load = useCallback(
    (signal: AbortSignal) => getTags(workspaceId, signal),
    [workspaceId],
  );
  const { state, reload } = useLoad(load);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete(tag: TagWithUses) {
    if (
      !window.confirm(
        `Delete the tag "${tag.name}"? It is removed from ${tag.uses} ${tag.uses === 1 ? "record" : "records"}.`,
      )
    )
      return;
    setError(null);
    try {
      await deleteTag(workspaceId, tag.id);
      reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete.");
    }
  }

  return (
    <Section aria-labelledby="tags-title">
      <h2 id="tags-title">Tags</h2>
      <Hint>
        Tags are created while editing a record. Here you can rename them,
        change their colour, merge duplicates or delete ones you no longer use.
      </Hint>
      {!canEdit && <Notice variant="info">Only admins can change tags.</Notice>}
      {error && <Notice variant="error">{error}</Notice>}
      {state.status === "loading" && (
        <StatusMessage>Loading tags…</StatusMessage>
      )}
      {state.status === "error" && (
        <ErrorState message={state.message} onRetry={reload} />
      )}
      {state.status === "ready" && (
        <DataTable
          caption={`${state.value.length} ${state.value.length === 1 ? "tag" : "tags"}`}
          items={state.value}
          getId={(tag) => tag.id}
          empty={<EmptyState title="No tags yet" />}
          columns={[
            { id: "name", header: "Tag", render: (tag) => tag.name },
            { id: "color", header: "Colour", render: (tag) => tag.color },
            { id: "uses", header: "Records", render: (tag) => tag.uses },
            {
              id: "actions",
              header: "Actions",
              render: (tag) =>
                canEdit && (
                  <Actions>
                    <Button
                      size="sm"
                      aria-label={`Edit tag ${tag.name}`}
                      onClick={() => setEditing({ kind: "edit", tag })}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      aria-label={`Merge tag ${tag.name} into another`}
                      disabled={state.value.length < 2}
                      onClick={() => setEditing({ kind: "merge", tag })}
                    >
                      Merge…
                    </Button>
                    <Button
                      size="sm"
                      aria-label={`Delete tag ${tag.name}`}
                      onClick={() => void handleDelete(tag)}
                    >
                      Delete
                    </Button>
                  </Actions>
                ),
            },
          ]}
        />
      )}
      {editing && state.status === "ready" && (
        <TagDialog
          editing={editing}
          others={state.value.filter((tag) => tag.id !== editing.tag.id)}
          workspaceId={workspaceId}
          onDone={() => {
            setEditing(null);
            reload();
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </Section>
  );
}

function TagDialog({
  editing,
  others,
  workspaceId,
  onDone,
  onClose,
}: {
  editing: Editing;
  others: readonly TagWithUses[];
  workspaceId: string;
  onDone: () => void;
  onClose: () => void;
}) {
  const { tag } = editing;
  const [name, setName] = useState(tag.name);
  const [color, setColor] = useState(tag.color);
  const [target, setTarget] = useState(others[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();
  const isMerge = editing.kind === "merge";
  const isDirty = isMerge ? false : name !== tag.name || color !== tag.color;

  async function handleSave() {
    setError(null);
    try {
      if (isMerge) await deleteTag(workspaceId, tag.id, target);
      else await updateTag(workspaceId, tag.id, { name: name.trim(), color });
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save.");
      return false;
    }
  }

  return (
    <EditorDialog
      title={isMerge ? `Merge ${tag.name}` : `Edit ${tag.name}`}
      context="Tag"
      isDirty={isDirty}
      isBusy={isPending}
      onClose={onClose}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (await submit(handleSave)) onDone();
        }}
      >
        <EditorContent>
          {isMerge ? (
            <FormField
              label="Merge into"
              hint={`Every record tagged "${tag.name}" gets the chosen tag, and "${tag.name}" is removed.`}
            >
              <select
                disabled={isPending}
                value={target}
                onChange={(event) => setTarget(event.target.value)}
              >
                {others.map((other) => (
                  <option key={other.id} value={other.id}>
                    {other.name}
                  </option>
                ))}
              </select>
            </FormField>
          ) : (
            <>
              <FormField label="Name">
                <input
                  required
                  maxLength={40}
                  disabled={isPending}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </FormField>
              <FormField label="Colour">
                <select
                  disabled={isPending}
                  value={color}
                  onChange={(event) =>
                    setColor(event.target.value as Tag["color"])
                  }
                >
                  {choiceColors.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </FormField>
            </>
          )}
          {error && <Notice variant="error">{error}</Notice>}
        </EditorContent>
        <EditorFooter>
          <Button
            type="submit"
            variant="primary"
            disabled={isPending || (isMerge && !target)}
          >
            {isPending ? "Saving…" : isMerge ? "Merge tags" : "Save tag"}
          </Button>
        </EditorFooter>
      </form>
    </EditorDialog>
  );
}
