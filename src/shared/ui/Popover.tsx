import "./popover-wide.css";
import type { ComponentProps } from "react";

type PopoverProps = ComponentProps<"div"> & {
  id: string;
  "aria-label": string;
  /** `wide` fits a row of controls, such as the filter editor. */
  size?: "default" | "wide";
};

export function Popover({
  size = "default",
  className = "",
  ...props
}: PopoverProps) {
  return (
    <div
      popover="auto"
      role="dialog"
      {...props}
      className={`popover ${size === "wide" ? "popover-wide" : ""} ${className}`.trim()}
    />
  );
}
