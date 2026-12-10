import type { ComponentPropsWithoutRef, MouseEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, IconButton } from "../Button";
import { CheckboxGroup } from "../CheckboxGroup";
import { CheckboxField } from "../ToolbarFields";
import {
  isGroup,
  newCondition,
  type FilterCondition,
  type FilterField,
  type FilterGroup,
  type FilterNode,
  type FilterOperator,
} from "./model";
import "./filter-builder.css";

export * from "./model";

type FilterBuilderProps = Omit<
  ComponentPropsWithoutRef<"div">,
  "onChange" | "children"
> & {
  fields: readonly FilterField[];
  value: FilterGroup;
  onChange: (value: FilterGroup) => void;
  /** Groups inside groups are available this many levels down; the top group is level 1. */
  maxDepth?: number;
};

/** Edits a tree of conditions joined by "all" or "any". It knows field types, not records. */
export function FilterBuilder({
  fields,
  value,
  onChange,
  maxDepth = 2,
  ...props
}: FilterBuilderProps) {
  return (
    <div {...props}>
      <GroupEditor
        fields={fields}
        group={value}
        depth={1}
        maxDepth={maxDepth}
        onChange={onChange}
      />
    </div>
  );
}

// A removed row takes the focused button with it; send focus to the nearest "Add condition".
function removeAndRefocus(event: MouseEvent<HTMLElement>, remove: () => void) {
  const group = event.currentTarget.closest(".ui-filter-group");
  remove();
  queueMicrotask(() =>
    (
      group?.querySelector<HTMLElement>("[data-add-condition]") ??
      document.querySelector<HTMLElement>("[data-add-condition]")
    )?.focus(),
  );
}

type GroupEditorProps = {
  fields: readonly FilterField[];
  group: FilterGroup;
  depth: number;
  maxDepth: number;
  onChange: (group: FilterGroup) => void;
  onRemove?: () => void;
};

function GroupEditor({
  fields,
  group,
  depth,
  maxDepth,
  onChange,
  onRemove,
}: GroupEditorProps) {
  const replace = (index: number, node: FilterNode) =>
    onChange({
      ...group,
      items: group.items.map((item, at) => (at === index ? node : item)),
    });
  const remove = (index: number) =>
    onChange({ ...group, items: group.items.filter((_, at) => at !== index) });
  return (
    <div
      className="ui-filter-group"
      role="group"
      aria-label={`Filter group ${depth}`}
    >
      <div className="ui-filter-head">
        Match
        <select
          aria-label="Match all or any"
          value={group.op}
          onChange={(event) =>
            onChange({ ...group, op: event.target.value as "and" | "or" })
          }
        >
          <option value="and">all</option>
          <option value="or">any</option>
        </select>
        of these
        {onRemove && (
          <IconButton
            size="sm"
            aria-label="Remove group"
            onClick={(event) => removeAndRefocus(event, onRemove)}
          >
            <Trash2 size={16} aria-hidden="true" />
          </IconButton>
        )}
      </div>
      {group.items.map((item, index) =>
        isGroup(item) ? (
          <GroupEditor
            // Position is the only identity a draft condition has.
            key={index}
            fields={fields}
            group={item}
            depth={depth + 1}
            maxDepth={maxDepth}
            onChange={(next) => replace(index, next)}
            onRemove={() => remove(index)}
          />
        ) : (
          <ConditionEditor
            key={index}
            fields={fields}
            condition={item}
            onChange={(next) => replace(index, next)}
            onRemove={() => remove(index)}
          />
        ),
      )}
      <div className="ui-filter-row">
        <Button
          size="sm"
          data-add-condition=""
          disabled={!fields.length}
          onClick={() =>
            onChange({
              ...group,
              items: [...group.items, newCondition(fields[0]!)],
            })
          }
        >
          <Plus size={16} aria-hidden="true" />
          Add condition
        </Button>
        {depth < maxDepth && (
          <Button
            size="sm"
            disabled={!fields.length}
            onClick={() =>
              onChange({
                ...group,
                items: [
                  ...group.items,
                  { op: "or", items: [newCondition(fields[0]!)] },
                ],
              })
            }
          >
            Add group
          </Button>
        )}
      </div>
    </div>
  );
}

function defaultValue(field: FilterField, operator: FilterOperator): unknown {
  if (operator.input === "many") return [];
  if (operator.input === "two") return field.kind === "number" ? [] : ["", ""];
  return undefined;
}

type ConditionEditorProps = {
  fields: readonly FilterField[];
  condition: FilterCondition;
  onChange: (condition: FilterCondition) => void;
  onRemove: () => void;
};

function ConditionEditor({
  fields,
  condition,
  onChange,
  onRemove,
}: ConditionEditorProps) {
  const field =
    fields.find((item) => item.key === condition.field) ?? fields[0]!;
  const operator =
    field.operators.find((item) => item.id === condition.op) ??
    field.operators[0]!;
  return (
    <div
      className="ui-filter-row"
      role="group"
      aria-label={`Condition on ${field.label}`}
    >
      <select
        aria-label="Field"
        value={field.key}
        onChange={(event) => {
          const next = fields.find((item) => item.key === event.target.value)!;
          onChange({
            field: next.key,
            op: next.operators[0]!.id,
            value: defaultValue(next, next.operators[0]!),
          });
        }}
      >
        {fields.map((item) => (
          <option key={item.key} value={item.key}>
            {item.label}
          </option>
        ))}
      </select>
      <select
        aria-label="Condition"
        value={operator.id}
        onChange={(event) => {
          const next = field.operators.find(
            (item) => item.id === event.target.value,
          )!;
          onChange({
            field: field.key,
            op: next.id,
            value:
              next.input === operator.input
                ? condition.value
                : defaultValue(field, next),
          });
        }}
      >
        {field.operators.map((item) => (
          <option key={item.id} value={item.id}>
            {item.label}
          </option>
        ))}
      </select>
      <ValueInput
        field={field}
        operator={operator}
        value={condition.value}
        onChange={(value) => onChange({ ...condition, value })}
      />
      <IconButton
        size="sm"
        aria-label={`Remove condition on ${field.label}`}
        onClick={(event) => removeAndRefocus(event, onRemove)}
      >
        <Trash2 size={16} aria-hidden="true" />
      </IconButton>
    </div>
  );
}

type ValueInputProps = {
  field: FilterField;
  operator: FilterOperator;
  value: unknown;
  onChange: (value: unknown) => void;
};

const inputType = { text: "text", number: "number", date: "date" } as const;

function ValueInput({ field, operator, value, onChange }: ValueInputProps) {
  const label = `${field.label} value`;
  if (operator.input === "none") return null;
  if (operator.input === "days")
    return (
      <input
        type="number"
        min={0}
        step={1}
        aria-label="Number of days"
        value={typeof value === "number" ? value : ""}
        onChange={(event) =>
          onChange(
            event.target.value === "" ? undefined : Number(event.target.value),
          )
        }
      />
    );
  if (operator.input === "many")
    return (
      <CheckboxGroup legend={label}>
        {(field.choices ?? []).map((choice) => {
          const picked = Array.isArray(value) ? (value as string[]) : [];
          return (
            <CheckboxField
              key={choice.id}
              label={choice.label}
              checked={picked.includes(choice.id)}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...picked, choice.id]
                    : picked.filter((id) => id !== choice.id),
                )
              }
            />
          );
        })}
      </CheckboxGroup>
    );
  if (field.kind === "boolean")
    return (
      <select
        aria-label={label}
        value={typeof value === "boolean" ? String(value) : ""}
        onChange={(event) =>
          onChange(
            event.target.value === ""
              ? undefined
              : event.target.value === "true",
          )
        }
      >
        <option value="">Choose…</option>
        <option value="true">Yes</option>
        <option value="false">No</option>
      </select>
    );
  if (field.kind === "choice")
    return (
      <select
        aria-label={label}
        value={typeof value === "string" ? value : ""}
        onChange={(event) => onChange(event.target.value || undefined)}
      >
        <option value="">Choose…</option>
        {(field.choices ?? []).map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.label}
          </option>
        ))}
      </select>
    );
  const type = inputType[field.kind];
  const parse = (text: string) =>
    field.kind === "number" ? (text === "" ? undefined : Number(text)) : text;
  const show = (part: unknown) =>
    typeof part === "number" || typeof part === "string" ? String(part) : "";
  if (operator.input === "two") {
    const pair = Array.isArray(value) ? value : [];
    const set = (at: 0 | 1, text: string) => {
      const next = [pair[0], pair[1]];
      next[at] = parse(text);
      onChange(next);
    };
    return (
      <div className="ui-filter-pair">
        <input
          type={type}
          aria-label={`${field.label} from`}
          value={show(pair[0])}
          onChange={(event) => set(0, event.target.value)}
        />
        <input
          type={type}
          aria-label={`${field.label} to`}
          value={show(pair[1])}
          onChange={(event) => set(1, event.target.value)}
        />
      </div>
    );
  }
  return (
    <input
      type={type}
      aria-label={label}
      step={field.kind === "number" ? "any" : undefined}
      maxLength={field.kind === "text" ? 200 : undefined}
      value={show(value)}
      onChange={(event) => onChange(parse(event.target.value))}
    />
  );
}
