import type { ComponentPropsWithoutRef } from "react";
import "./layout.css";

/** Text for assistive technology only. */
export function VisuallyHidden({
  className,
  ...props
}: ComponentPropsWithoutRef<"span">) {
  return (
    <span
      className={`ui-visually-hidden ${className ?? ""}`.trim()}
      {...props}
    />
  );
}
