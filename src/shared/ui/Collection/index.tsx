import type { ComponentProps } from "react";
import { Button } from "../Button";
export type RootProps = ComponentProps<"section">;
export function Root({ className = "", ...props }: RootProps) {
  return <section {...props} className={`record-list ${className}`.trim()} />;
}
type ToolbarProps = ComponentProps<"div">;
export function Toolbar({ className = "", ...props }: ToolbarProps) {
  return <div {...props} className={`pipeline-toolbar ${className}`.trim()} />;
}
type PaginationProps = ComponentProps<"footer"> & {
  canPrevious: boolean;
  canNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
};
export function Pagination({
  canPrevious,
  canNext,
  onPrevious,
  onNext,
  children,
  className = "",
  ...props
}: PaginationProps) {
  return (
    <footer {...props} className={`list-pagination ${className}`.trim()}>
      <span aria-live="polite">{children}</span>
      <div>
        <Button disabled={!canPrevious} onClick={onPrevious}>
          Previous
        </Button>
        <Button disabled={!canNext} onClick={onNext}>
          Next
        </Button>
      </div>
    </footer>
  );
}
export { SelectionBar } from "./SelectionBar";
