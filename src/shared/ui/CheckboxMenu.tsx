import { useId, type ReactNode } from "react";
import { Button } from "./Button";
import { Popover } from "./Popover";
import { CheckboxField } from "./ToolbarFields";
import "./menu.css";

type CheckboxMenuOption = { id: string; label: string };

type CheckboxMenuProps = {
  /** Names the trigger and the popup, for example "Stages". */
  label: string;
  icon?: ReactNode;
  options: readonly CheckboxMenuOption[];
  selectedIds: ReadonlySet<string>;
  onToggle: (id: string, isSelected: boolean) => void;
  onSelectAll: () => void;
  /** Back to the default selection. */
  onReset: () => void;
};

/** A filter that lets people tick any combination of options, with the count visible on the trigger. */
export function CheckboxMenu({
  label,
  icon,
  options,
  selectedIds,
  onToggle,
  onSelectAll,
  onReset,
}: CheckboxMenuProps) {
  const id = useId();
  const selectedCount = options.filter((option) =>
    selectedIds.has(option.id),
  ).length;
  return (
    <>
      <Button popoverTarget={id} aria-haspopup="dialog">
        {icon}
        {label} · {selectedCount} of {options.length}
      </Button>
      <Popover id={id} aria-label={label} className="ui-menu">
        <div className="ui-menu-options">
          {options.map((option) => (
            <CheckboxField
              key={option.id}
              label={option.label}
              checked={selectedIds.has(option.id)}
              onChange={(event) => onToggle(option.id, event.target.checked)}
            />
          ))}
        </div>
        <div className="ui-menu-footer">
          <Button size="sm" onClick={onSelectAll}>
            Show all
          </Button>
          <Button size="sm" onClick={onReset}>
            Reset
          </Button>
        </div>
      </Popover>
    </>
  );
}
