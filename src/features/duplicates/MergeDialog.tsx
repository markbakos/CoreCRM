import { useState } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { Button } from "../../shared/ui/Button";
import { DataTable } from "../../shared/ui/DataTable";
import {
  EditorContent,
  EditorDialog,
  EditorFooter,
} from "../../shared/ui/EditorDialog";
import { FormSection } from "../../shared/ui/FormField";
import { Hint } from "../../shared/ui/Notice";
import { formatCustomValue, type CustomField, type MemberRef } from "../fields";
import type { DuplicateRecord, MergeEntity, MergePick } from "./api";

type MergeDialogProps = {
  entity: MergeEntity;
  survivor: DuplicateRecord;
  merged: DuplicateRecord;
  fields: readonly CustomField[];
  members: readonly MemberRef[];
  onMerge: (pick: MergePick) => Promise<void>;
  onClose: () => void;
};

type Row = {
  key: string;
  label: string;
  survivor: string;
  merged: string;
  /** Notes can keep both texts. */
  canKeepBoth: boolean;
};

const plain: Record<
  MergeEntity,
  { key: string; label: string; canKeepBoth?: boolean }[]
> = {
  company: [
    { key: "name", label: "Name" },
    { key: "domain", label: "Website" },
    { key: "industry", label: "Industry" },
    { key: "notes", label: "Notes", canKeepBoth: true },
  ],
  contact: [
    { key: "name", label: "Name" },
    { key: "email", label: "Email" },
    { key: "phone", label: "Phone" },
    { key: "jobTitle", label: "Job title" },
    { key: "companyId", label: "Company" },
    { key: "notes", label: "Notes", canKeepBoth: true },
  ],
};

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Which value each field keeps when two records become one. */
export function MergeDialog({
  entity,
  survivor,
  merged,
  fields,
  members,
  onMerge,
  onClose,
}: MergeDialogProps) {
  const [pick, setPick] = useState<MergePick>({});
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();
  const custom = (record: DuplicateRecord) =>
    (record.custom ?? {}) as Record<string, unknown>;
  const rows: Row[] = [
    ...plain[entity].map<Row>((field) => {
      const show = (record: DuplicateRecord) =>
        field.key === "companyId"
          ? text(record.companyName)
          : text(record[field.key]);
      return {
        key: field.key,
        label: field.label,
        survivor: show(survivor),
        merged: show(merged),
        canKeepBoth: field.canKeepBoth ?? false,
      };
    }),
    ...fields
      .filter((field) => !field.archivedAt)
      .map<Row>((field) => ({
        key: `custom.${field.key}`,
        label: field.label,
        survivor: formatCustomValue(field, custom(survivor)[field.key], {
          members,
        }),
        merged: formatCustomValue(field, custom(merged)[field.key], {
          members,
        }),
        canKeepBoth: false,
      })),
  ].filter((row) => row.survivor !== row.merged);
  const choice = (row: Row) => pick[row.key] ?? "survivor";

  return (
    <EditorDialog
      title={`Merge ${merged.name} into ${survivor.name}`}
      context="Merge"
      description="Contacts, deals, tasks, notes and history of the other record move to the one you keep. Empty fields are filled from it. You can undo a merge for 7 days."
      isDirty={Object.keys(pick).length > 0}
      isBusy={isPending}
      onClose={onClose}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const done = await submit(async () => {
            try {
              await onMerge(pick);
              return true;
            } catch (caught) {
              setError(
                caught instanceof Error ? caught.message : "Could not merge.",
              );
              return false;
            }
          });
          if (done) onClose();
        }}
      >
        <EditorContent>
          <FormSection heading="Fields that differ">
            {rows.length === 0 ? (
              <Hint>These records have the same details.</Hint>
            ) : (
              <DataTable
                caption="Choose the value to keep for each field"
                items={rows}
                getId={(row) => row.key}
                empty={null}
                columns={[
                  { id: "field", header: "Field", render: (row) => row.label },
                  {
                    id: "keep",
                    header: `Keep (${survivor.name})`,
                    render: (row) => (
                      <PickRadio
                        row={row}
                        value="survivor"
                        current={choice(row)}
                        onPick={(value) =>
                          setPick({ ...pick, [row.key]: value })
                        }
                        text={row.survivor}
                      />
                    ),
                  },
                  {
                    id: "other",
                    header: `Use (${merged.name})`,
                    render: (row) => (
                      <PickRadio
                        row={row}
                        value="merged"
                        current={choice(row)}
                        onPick={(value) =>
                          setPick({ ...pick, [row.key]: value })
                        }
                        text={row.merged}
                      />
                    ),
                  },
                  {
                    id: "both",
                    header: "Both",
                    render: (row) =>
                      row.canKeepBoth && (
                        <PickRadio
                          row={row}
                          value="both"
                          current={choice(row)}
                          onPick={(value) =>
                            setPick({ ...pick, [row.key]: value })
                          }
                          text="Keep both"
                        />
                      ),
                  },
                ]}
              />
            )}
          </FormSection>
        </EditorContent>
        <EditorFooter error={error}>
          <Button variant="primary" type="submit" disabled={isPending}>
            {isPending ? "Merging…" : `Merge into ${survivor.name}`}
          </Button>
        </EditorFooter>
      </form>
    </EditorDialog>
  );
}

type PickRadioProps = {
  row: Row;
  value: "survivor" | "merged" | "both";
  current: string;
  text: string;
  onPick: (value: "survivor" | "merged" | "both") => void;
};

function PickRadio({ row, value, current, text, onPick }: PickRadioProps) {
  return (
    <>
      <input
        type="radio"
        name={`pick-${row.key}`}
        aria-label={`${row.label}: ${value === "both" ? "keep both" : text || "empty"}`}
        checked={current === value}
        onChange={() => onPick(value)}
      />{" "}
      {value === "both" ? null : text || "—"}
    </>
  );
}
