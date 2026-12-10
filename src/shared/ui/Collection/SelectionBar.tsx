import type { ComponentProps } from "react";
import { Button } from "../Button";

type SelectionBarProps = ComponentProps<"div"> & {
  /** How many rows are ticked right now. */
  count: number;
  /** How many rows the filter matches in all, when more than the ticked ones. */
  totalMatching: number;
  isAllMatching: boolean;
  onSelectAllMatching: () => void;
  onClear: () => void;
};

/** Says how many rows are selected and offers to extend the selection to every match. Actions go in as children. */
export function SelectionBar({
  count,
  totalMatching,
  isAllMatching,
  onSelectAllMatching,
  onClear,
  children,
  className = "",
  ...props
}: SelectionBarProps) {
  if (!count && !isAllMatching) return null;
  return (
    <div
      role="region"
      aria-label="Selection"
      {...props}
      className={`pipeline-toolbar ${className}`.trim()}
    >
      <span role="status">
        {isAllMatching
          ? `All ${totalMatching} matching selected.`
          : `${count} selected.`}
      </span>
      {!isAllMatching && totalMatching > count && (
        <Button variant="text" onClick={onSelectAllMatching}>
          Select all {totalMatching} matching
        </Button>
      )}
      {children}
      <Button variant="text" onClick={onClear}>
        Clear selection
      </Button>
    </div>
  );
}
