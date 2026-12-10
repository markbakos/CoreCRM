import { FormSection } from "../../shared/ui/FormField";
import { CustomFieldInputs } from "./CustomFieldInput";
import { TagField } from "./TagField";
import type { MemberRef } from "./api";
import type { CustomField, CustomValues, Tag } from "./model";

/** What the editors need to know about the workspace beyond the record itself. */
export type EditorLookups = {
  fields: readonly CustomField[];
  members: readonly MemberRef[];
  tags: readonly Tag[];
  defaultCurrency: string;
  onTagCreated: (tag: Tag) => void;
};

type RecordExtrasProps = {
  workspaceId: string;
  lookups: EditorLookups;
  custom: CustomValues;
  tagIds: readonly string[];
  disabled: boolean;
  onCustomChange: (custom: CustomValues) => void;
  onTagIdsChange: (tagIds: string[]) => void;
};

/** The workspace's custom fields and tags for a record, the same in every editor. */
export function RecordExtras({
  workspaceId,
  lookups,
  custom,
  tagIds,
  disabled,
  onCustomChange,
  onTagIdsChange,
}: RecordExtrasProps) {
  const hasFields = lookups.fields.some((field) => !field.archivedAt);
  return (
    <>
      {hasFields && (
        <FormSection heading="Custom fields">
          <CustomFieldInputs
            fields={lookups.fields}
            values={custom}
            members={lookups.members}
            defaultCurrency={lookups.defaultCurrency}
            disabled={disabled}
            onChange={onCustomChange}
          />
        </FormSection>
      )}
      <FormSection heading="Tags">
        <TagField
          workspaceId={workspaceId}
          tags={lookups.tags}
          value={tagIds}
          disabled={disabled}
          onChange={onTagIdsChange}
          onTagCreated={lookups.onTagCreated}
        />
      </FormSection>
    </>
  );
}
