import { useId, useState } from "react";
import { Filter } from "lucide-react";
import { Button } from "../../shared/ui/Button";
import {
  FilterBuilder,
  countConditions,
  isFilterComplete,
  isGroup,
  type FilterField,
  type FilterGroup,
  type FilterNode,
} from "../../shared/ui/FilterBuilder";
import { Popover } from "../../shared/ui/Popover";
import { Actions, Stack } from "../../shared/ui/Stack";
import { Hint } from "../../shared/ui/Notice";

type FilterPanelProps = {
  fields: readonly FilterField[];
  value: FilterNode | undefined;
  onApply: (value: FilterNode | undefined) => void;
};

const asGroup = (node: FilterNode | undefined): FilterGroup =>
  !node
    ? { op: "and", items: [] }
    : isGroup(node)
      ? node
      : { op: "and", items: [node] };

/** A button that opens the filter editor and shows how many conditions are applied. */
export function FilterPanel({ fields, value, onApply }: FilterPanelProps) {
  const id = useId();
  const [draft, setDraft] = useState<FilterGroup>(asGroup(value));
  const applied = countConditions(value);
  const canApply = isFilterComplete(draft, fields);
  const hints = new Set(
    draft.items.flatMap((item) =>
      !isGroup(item) ? [fields.find((f) => f.key === item.field)?.hint] : [],
    ),
  );
  return (
    <>
      <Button
        popoverTarget={id}
        aria-haspopup="dialog"
        onClick={() => setDraft(asGroup(value))}
      >
        <Filter size={16} aria-hidden="true" />
        Filters{applied ? ` · ${applied}` : ""}
      </Button>
      <Popover id={id} aria-label="Filters" size="wide">
        <Stack gap="sm">
          {fields.length ? (
            <FilterBuilder fields={fields} value={draft} onChange={setDraft} />
          ) : (
            <Hint>Nothing to filter by yet.</Hint>
          )}
          {[...hints].filter(Boolean).map((hint) => (
            <Hint key={hint}>{hint}</Hint>
          ))}
          <Actions align="end">
            <Button
              onClick={() => {
                setDraft({ op: "and", items: [] });
                onApply(undefined);
              }}
            >
              Clear filters
            </Button>
            <Button
              variant="primary"
              disabled={!canApply}
              popoverTarget={id}
              popoverTargetAction="hide"
              onClick={() => onApply(draft.items.length ? draft : undefined)}
            >
              Apply filters
            </Button>
          </Actions>
        </Stack>
      </Popover>
    </>
  );
}
