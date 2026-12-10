import { useState } from "react";
import { Button } from "../../shared/ui/Button";
import { CheckboxGroup } from "../../shared/ui/CheckboxGroup";
import { FormRow } from "../../shared/ui/FormField";
import { Hint, Notice } from "../../shared/ui/Notice";
import { CheckboxField } from "../../shared/ui/ToolbarFields";
import { createTag } from "./api";
import type { Tag } from "./model";

type TagFieldProps = {
  workspaceId: string;
  tags: readonly Tag[];
  /** The ids of the tags this record has. */
  value: readonly string[];
  disabled?: boolean;
  onChange: (tagIds: string[]) => void;
  /** Called with a tag that was created here so the list of tags can include it. */
  onTagCreated: (tag: Tag) => void;
};

/** Tick the tags a record has, or make a new one on the spot. */
export function TagField({
  workspaceId,
  tags,
  value,
  disabled,
  onChange,
  onTagCreated,
}: TagFieldProps) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleAdd() {
    if (!name.trim()) return;
    setError(null);
    try {
      const tag = await createTag(workspaceId, name.trim());
      onTagCreated(tag);
      if (!value.includes(tag.id)) onChange([...value, tag.id]);
      setName("");
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not add the tag.",
      );
    }
  }

  return (
    <>
      {tags.length > 0 ? (
        <CheckboxGroup legend="Tags" disabled={disabled}>
          {tags.map((tag) => (
            <CheckboxField
              key={tag.id}
              label={tag.name}
              checked={value.includes(tag.id)}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...value, tag.id]
                    : value.filter((id) => id !== tag.id),
                )
              }
            />
          ))}
        </CheckboxGroup>
      ) : (
        <Hint>No tags yet. Add the first one below.</Hint>
      )}
      <FormRow>
        <input
          aria-label="New tag"
          placeholder="New tag"
          maxLength={40}
          disabled={disabled}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void handleAdd();
            }
          }}
        />
        <Button
          disabled={disabled || !name.trim()}
          onClick={() => void handleAdd()}
        >
          Add tag
        </Button>
      </FormRow>
      {error && <Notice variant="error">{error}</Notice>}
    </>
  );
}
