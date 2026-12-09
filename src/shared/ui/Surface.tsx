import type { ComponentPropsWithoutRef } from "react";
import "./layout.css";

type SurfaceProps = ComponentPropsWithoutRef<"div"> & {
  /** `form` limits the width to a comfortable reading and typing measure. */
  measure?: "full" | "form";
};

/** The padded content area of a page. */
export function Surface({
  measure = "full",
  className,
  ...props
}: SurfaceProps) {
  return (
    <div
      className={`ui-surface ${measure === "form" ? "ui-surface-form" : ""} ${className ?? ""}`.trim()}
      {...props}
    />
  );
}
