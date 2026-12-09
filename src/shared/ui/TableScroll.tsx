import type { ComponentPropsWithoutRef } from "react";
import "./layout.css";

/** Lets a wide native table scroll sideways instead of breaking the page. */
export function TableScroll({
  className,
  ...props
}: ComponentPropsWithoutRef<"div">) {
  return (
    <div className={`ui-table-scroll ${className ?? ""}`.trim()} {...props} />
  );
}
