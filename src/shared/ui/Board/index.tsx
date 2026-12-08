import type { ComponentProps, ReactNode } from "react";
import { Plus } from "lucide-react";
import { IconButton } from "../Button";
export function Root({ className = "", ...props }: ComponentProps<"div">) {
  return <div className={`board ${className}`.trim()} {...props} />;
}
export type ColumnProps = Omit<ComponentProps<"section">, "title"> & {
  title: string;
  count: number;
  summary: ReactNode;
  indicator?: ReactNode;
  action?: ReactNode;
};
export function Column({
  title,
  count,
  summary,
  indicator,
  action,
  children,
  className = "",
  ...props
}: ColumnProps) {
  return (
    <section
      className={`board-column ${className}`.trim()}
      aria-label={title}
      {...props}
    >
      <header>
        {indicator}
        <h2>{title}</h2>
        <span className="board-count">{count}</span>
        {action}
      </header>
      <div className="board-summary">{summary}</div>
      <div className="board-items">{children}</div>
    </section>
  );
}
export function AddItemButton({
  "aria-label": label,
  ...props
}: ComponentProps<typeof IconButton>) {
  return (
    <IconButton aria-label={label} {...props}>
      <Plus size={15} aria-hidden="true" />
    </IconButton>
  );
}
