import { useState } from "react";
import { Plus } from "lucide-react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { Button } from "../../shared/ui/Button";
import {
  EditorContent,
  EditorDialog,
  EditorFooter,
} from "../../shared/ui/EditorDialog";
import { FormField, FormRow, FormSection } from "../../shared/ui/FormField";
import { Hint } from "../../shared/ui/Notice";
import { CustomFieldInput } from "./CustomFieldInput";
import { CheckboxField } from "../../shared/ui/ToolbarFields";
import { CurrencySelect } from "../../shared/ui/CurrencySelect";
import type { FieldInput } from "./api";
import {
  fieldTypeLabels,
  fieldTypes,
  type Choice,
  type CustomField,
} from "./model";

type FieldEditorProps = {
  /** The field being changed, or null for a new one. */
  field: CustomField | null;
  entityLabel: string;
  defaultCurrency: string;
  onSave: (input: FieldInput) => Promise<void>;
  onClose: () => void;
};

type DraftChoice = Pick<Choice, "label"> &
  Partial<Pick<Choice, "id" | "archived">>;

export function FieldEditor({
  field,
  entityLabel,
  defaultCurrency,
  onSave,
  onClose,
}: FieldEditorProps) {
  const [draft, setDraft] = useState<FieldInput>(
    field
      ? {
          label: field.label,
          type: field.type,
          options: field.options,
          required: field.required,
          help: field.help,
          pinned: field.pinned,
          defaultValue: field.defaultValue ?? null,
        }
      : {
          label: "",
          type: "text",
          options: {},
          required: false,
          help: null,
          pinned: false,
          defaultValue: null,
        },
  );
  const [choices, setChoices] = useState<DraftChoice[]>(
    field?.options.choices ?? [{ label: "" }],
  );
  const [error, setError] = useState<string | null>(null);
  const { isPending, submitError, submit } = useAsyncSubmit();
  const hasChoices = draft.type === "choice" || draft.type === "multichoice";
  const isDirty = field
    ? JSON.stringify({ ...draft, c: choices }) !==
      JSON.stringify({
        label: field.label,
        type: field.type,
        options: field.options,
        required: field.required,
        help: field.help,
        pinned: field.pinned,
        defaultValue: field.defaultValue ?? null,
        c: field.options.choices ?? [{ label: "" }],
      })
    : draft.label !== "" || choices.some((choice) => choice.label);

  // A default for a choice needs saved choice ids, and a person has no sensible default.
  const canDefault = draft.type !== "user" && (!hasChoices || !!field);
  const defaultField: CustomField = {
    id: "default-value",
    entity: field?.entity ?? "company",
    key: "default",
    label: "Default value",
    type: draft.type,
    options: {
      ...(draft.options.currency ? { currency: draft.options.currency } : {}),
      ...(draft.options.decimals !== undefined
        ? { decimals: draft.options.decimals }
        : {}),
      ...(hasChoices ? { choices: field?.options.choices ?? [] } : {}),
    },
    required: false,
    defaultValue: null,
    help: "Filled into new records.",
    position: 0,
    pinned: false,
    archivedAt: null,
    version: 1,
  };

  async function handleSubmit() {
    setError(null);
    const kept = choices
      .map((choice) => ({ ...choice, label: choice.label.trim() }))
      .filter((choice) => choice.label);
    const options = hasChoices
      ? { choices: kept }
      : draft.type === "money"
        ? { currency: draft.options.currency ?? defaultCurrency }
        : draft.type === "number" && draft.options.decimals !== undefined
          ? { decimals: draft.options.decimals }
          : {};
    try {
      await onSave({
        ...draft,
        label: draft.label.trim(),
        options,
        defaultValue: canDefault ? (draft.defaultValue ?? null) : null,
      });
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save.");
      return false;
    }
  }

  return (
    <EditorDialog
      title={field ? field.label : "New field"}
      context={`${entityLabel} field`}
      isDirty={isDirty}
      isBusy={isPending}
      onClose={onClose}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (await submit(handleSubmit)) onClose();
        }}
      >
        <EditorContent>
          <FormSection heading="Field">
            <FormField label="Name">
              <input
                required
                maxLength={60}
                disabled={isPending}
                value={draft.label}
                onChange={(event) =>
                  setDraft({ ...draft, label: event.target.value })
                }
              />
            </FormField>
            <FormField
              label="Type"
              hint={
                field
                  ? "Changing the type keeps values that still fit and rejects the rest."
                  : undefined
              }
            >
              <select
                disabled={isPending}
                value={draft.type}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    type: event.target.value as CustomField["type"],
                    defaultValue: null,
                  })
                }
              >
                {fieldTypes.map((type) => (
                  <option key={type} value={type}>
                    {fieldTypeLabels[type]}
                  </option>
                ))}
              </select>
            </FormField>
            {draft.type === "money" && (
              <FormField label="Currency">
                <CurrencySelect
                  disabled={isPending}
                  value={draft.options.currency ?? defaultCurrency}
                  onValueChange={(currency) =>
                    setDraft({
                      ...draft,
                      options: { ...draft.options, currency },
                    })
                  }
                />
              </FormField>
            )}
            {draft.type === "number" && (
              <FormField label="Decimal places" hint="Leave empty for any.">
                <input
                  type="number"
                  min={0}
                  max={6}
                  disabled={isPending}
                  value={draft.options.decimals ?? ""}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      options: {
                        ...draft.options,
                        decimals:
                          event.target.value === ""
                            ? undefined
                            : Number(event.target.value),
                      },
                    })
                  }
                />
              </FormField>
            )}
            {canDefault && (
              <CustomFieldInput
                field={defaultField}
                value={draft.defaultValue ?? null}
                members={[]}
                defaultCurrency={defaultCurrency}
                disabled={isPending}
                onChange={(value) =>
                  setDraft({ ...draft, defaultValue: value })
                }
              />
            )}
            <FormField label="Help text" hint="Shown under the field.">
              <input
                maxLength={200}
                disabled={isPending}
                value={draft.help ?? ""}
                onChange={(event) =>
                  setDraft({ ...draft, help: event.target.value || null })
                }
              />
            </FormField>
            <CheckboxField
              label="Required when creating a record"
              disabled={isPending}
              checked={draft.required}
              onChange={(event) =>
                setDraft({ ...draft, required: event.target.checked })
              }
            />
            <CheckboxField
              label="Show on cards and at the top of the record"
              disabled={isPending}
              checked={draft.pinned}
              onChange={(event) =>
                setDraft({ ...draft, pinned: event.target.checked })
              }
            />
          </FormSection>
          {hasChoices && (
            <FormSection heading="Choices">
              <Hint>
                A choice that is in use can be archived but not removed.
              </Hint>
              {choices.map((choice, index) => (
                <FormRow key={choice.id ?? `new-${index}`}>
                  <FormField label={`Choice ${index + 1}`}>
                    <input
                      maxLength={60}
                      disabled={isPending}
                      value={choice.label}
                      onChange={(event) =>
                        setChoices(
                          choices.map((item, at) =>
                            at === index
                              ? { ...item, label: event.target.value }
                              : item,
                          ),
                        )
                      }
                    />
                  </FormField>
                  {choice.id && (
                    <CheckboxField
                      label="Archived"
                      disabled={isPending}
                      checked={choice.archived === true}
                      onChange={(event) =>
                        setChoices(
                          choices.map((item, at) =>
                            at === index
                              ? { ...item, archived: event.target.checked }
                              : item,
                          ),
                        )
                      }
                    />
                  )}
                </FormRow>
              ))}
              <div>
                <Button
                  disabled={isPending || choices.length >= 50}
                  onClick={() => setChoices([...choices, { label: "" }])}
                >
                  <Plus size={16} aria-hidden="true" />
                  Add choice
                </Button>
              </div>
            </FormSection>
          )}
        </EditorContent>
        <EditorFooter error={[error, submitError].filter(Boolean).join(" ")}>
          <Button variant="primary" type="submit" disabled={isPending}>
            {isPending ? "Saving…" : field ? "Save field" : "Add field"}
          </Button>
        </EditorFooter>
      </form>
    </EditorDialog>
  );
}
