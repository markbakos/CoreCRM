import type { ComponentPropsWithoutRef } from "react";
import "./chip.css";

type ChipProps = ComponentPropsWithoutRef<"span"> & {
  variant?: "neutral" | "danger" | "warning" | "success" | "info";
};

/** A short label for a state or a date. The text carries the meaning; colour only reinforces it. */
export function Chip({ variant = "neutral", className, ...props }: ChipProps) {
  return (
    <span
      className={`ui-chip ui-chip-${variant} ${className ?? ""}`.trim()}
      {...props}
    />
  );
}
