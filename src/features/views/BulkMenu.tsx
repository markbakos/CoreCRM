import { useId, useState } from "react";
import { Button } from "../../shared/ui/Button";
import { Popover } from "../../shared/ui/Popover";
import { Stack } from "../../shared/ui/Stack";
import { FormField } from "../../shared/ui/FormField";
import { CustomFieldInput, type CustomField, type MemberRef } from "../fields";
import type { BulkAction } from "./api";

type BulkMenuProps = {
  /** What the selection is, for the button: "3 companies". */
  selectionLabel: string;
  tags: readonly { id: string; name: string }[];
  fields: readonly CustomField[];
  members: readonly MemberRef[];
  defaultCurrency: string;
  isBusy: boolean;
  /** Whether archived records are being listed, so Restore makes sense. */
  showsArchived: boolean;
  /** People a record can be given to; leave out where records have no owner. */
  owners?: readonly MemberRef[];
  /** Stages a record can be moved to; leave out where records have none. */
  stages?: readonly { id: string; name: string }[];
  onRun: (action: BulkAction) => void;
};

/** Changes to apply to every selected record at once. */
export function BulkMenu({
  selectionLabel,
  tags,
  fields,
  members,
  defaultCurrency,
  isBusy,
  showsArchived,
  owners,
  stages,
  onRun,
}: BulkMenuProps) {
  const id = useId();
  const [tagId, setTagId] = useState("");
  const [fieldKey, setFieldKey] = useState("");
  const [value, setValue] = useState<unknown>(null);
  const [ownerId, setOwnerId] = useState("");
  const [stageId, setStageId] = useState("");
  const field = fields.find((item) => item.key === fieldKey);
  return (
    <>
      <Button popoverTarget={id} aria-haspopup="dialog" disabled={isBusy}>
        Change {selectionLabel}…
      </Button>
      <Popover id={id} aria-label="Change selected records" size="wide">
        <Stack gap="md">
          <Stack gap="sm">
            <Button
              disabled={isBusy}
              onClick={() => onRun({ type: "archive" })}
            >
              Archive
            </Button>
            {showsArchived && (
              <Button
                disabled={isBusy}
                onClick={() => onRun({ type: "restore" })}
              >
                Restore
              </Button>
            )}
          </Stack>
          {tags.length > 0 && (
            <FormField label="Tag">
              <select
                value={tagId}
                onChange={(event) => setTagId(event.target.value)}
              >
                <option value="">Choose a tag…</option>
                {tags.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.name}
                  </option>
                ))}
              </select>
            </FormField>
          )}
          {tagId && (
            <Stack gap="sm">
              <Button
                disabled={isBusy}
                onClick={() => onRun({ type: "add_tag", tagId })}
              >
                Add tag
              </Button>
              <Button
                disabled={isBusy}
                onClick={() => onRun({ type: "remove_tag", tagId })}
              >
                Remove tag
              </Button>
            </Stack>
          )}
          {owners && (
            <FormField label="Give to">
              <select
                value={ownerId}
                onChange={(event) => setOwnerId(event.target.value)}
              >
                <option value="">Choose a person…</option>
                <option value="none">Nobody (unassigned)</option>
                {owners.map((person) => (
                  <option key={person.userId} value={person.userId}>
                    {person.name}
                  </option>
                ))}
              </select>
            </FormField>
          )}
          {ownerId && (
            <Button
              disabled={isBusy}
              onClick={() =>
                onRun({
                  type: "set_owner",
                  ownerId: ownerId === "none" ? null : ownerId,
                })
              }
            >
              Change owner
            </Button>
          )}
          {stages && (
            <FormField label="Move to stage">
              <select
                value={stageId}
                onChange={(event) => setStageId(event.target.value)}
              >
                <option value="">Choose a stage…</option>
                {stages.map((stage) => (
                  <option key={stage.id} value={stage.id}>
                    {stage.name}
                  </option>
                ))}
              </select>
            </FormField>
          )}
          {stageId && (
            <Button
              disabled={isBusy}
              onClick={() => onRun({ type: "move_stage", stageId })}
            >
              Move deals
            </Button>
          )}
          {fields.length > 0 && (
            <FormField label="Set a field">
              <select
                value={fieldKey}
                onChange={(event) => {
                  setFieldKey(event.target.value);
                  setValue(null);
                }}
              >
                <option value="">Choose a field…</option>
                {fields.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>
            </FormField>
          )}
          {field && (
            <>
              <CustomFieldInput
                field={{ ...field, required: false }}
                value={value}
                members={members}
                defaultCurrency={defaultCurrency}
                onChange={setValue}
              />
              <Button
                disabled={isBusy}
                onClick={() =>
                  onRun({ type: "set_field", key: field.key, value })
                }
              >
                {value === null ? "Clear field" : "Set field"}
              </Button>
            </>
          )}
        </Stack>
      </Popover>
    </>
  );
}
