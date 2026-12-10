import { useState } from "react";
import { Button } from "../../shared/ui/Button";
import {
  EditorContent,
  EditorDialog,
  EditorFooter,
} from "../../shared/ui/EditorDialog";
import { FormField, FormSection } from "../../shared/ui/FormField";
import { InlineField, CheckboxField } from "../../shared/ui/ToolbarFields";
import { Hint } from "../../shared/ui/Notice";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import type { SavedView } from "./api";

type ViewBarProps = {
  views: readonly SavedView[];
  activeId: string | null;
  /** The list differs from the selected view (or from the plain list when none is selected). */
  isChanged: boolean;
  canShare: boolean;
  onSelect: (id: string | null) => void;
  onUpdate: () => Promise<void>;
  onCreate: (input: {
    name: string;
    shared: boolean;
    isDefault: boolean;
  }) => Promise<void>;
  onDelete: () => Promise<void>;
};

/** Pick a saved view, and save the current filters, sort and columns as a new one or over the selected one. */
export function ViewBar({
  views,
  activeId,
  isChanged,
  canShare,
  onSelect,
  onUpdate,
  onCreate,
  onDelete,
}: ViewBarProps) {
  const [isNaming, setIsNaming] = useState(false);
  const active = views.find((view) => view.id === activeId) ?? null;
  return (
    <>
      <InlineField label="View">
        <select
          aria-label="View"
          value={active?.id ?? ""}
          onChange={(event) => onSelect(event.target.value || null)}
        >
          <option value="">All records</option>
          {views.map((view) => (
            <option key={view.id} value={view.id}>
              {view.name}
              {view.shared ? " · shared" : ""}
              {view.isDefault ? " · default" : ""}
            </option>
          ))}
        </select>
      </InlineField>
      {active?.canEdit && isChanged && (
        <Button onClick={() => void onUpdate()}>Update view</Button>
      )}
      {(isChanged || !active) && (
        <Button onClick={() => setIsNaming(true)}>Save as view…</Button>
      )}
      {active?.canEdit && (
        <Button
          onClick={() => {
            if (window.confirm(`Delete the view "${active.name}"?`))
              void onDelete();
          }}
        >
          Delete view
        </Button>
      )}
      {isNaming && (
        <NameViewDialog
          canShare={canShare}
          onSave={onCreate}
          onClose={() => setIsNaming(false)}
        />
      )}
    </>
  );
}

type NameViewDialogProps = {
  canShare: boolean;
  onSave: ViewBarProps["onCreate"];
  onClose: () => void;
};

function NameViewDialog({ canShare, onSave, onClose }: NameViewDialogProps) {
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [isDefault, setIsDefault] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();
  return (
    <EditorDialog
      title="Save view"
      description="A view remembers the filters, sorting, search and columns of this list."
      isDirty={name !== ""}
      isBusy={isPending}
      onClose={onClose}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const saved = await submit(async () => {
            try {
              await onSave({
                name: name.trim(),
                shared,
                isDefault: shared && isDefault,
              });
              return true;
            } catch (caught) {
              setError(
                caught instanceof Error ? caught.message : "Could not save.",
              );
              return false;
            }
          });
          if (saved) onClose();
        }}
      >
        <EditorContent>
          <FormSection heading="View">
            <FormField label="Name">
              <input
                required
                maxLength={60}
                disabled={isPending}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </FormField>
            <CheckboxField
              label="Share with everyone in the workspace"
              disabled={isPending}
              checked={shared}
              onChange={(event) => setShared(event.target.checked)}
            />
            {shared && canShare && (
              <CheckboxField
                label="Open this view first for everyone"
                disabled={isPending}
                checked={isDefault}
                onChange={(event) => setIsDefault(event.target.checked)}
              />
            )}
            {!shared && (
              <Hint>Only you can see a view that is not shared.</Hint>
            )}
          </FormSection>
        </EditorContent>
        <EditorFooter error={error}>
          <Button variant="primary" type="submit" disabled={isPending}>
            {isPending ? "Saving…" : "Save view"}
          </Button>
        </EditorFooter>
      </form>
    </EditorDialog>
  );
}
