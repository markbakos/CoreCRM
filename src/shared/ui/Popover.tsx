import type { ComponentProps } from "react";

export type PopoverProps = ComponentProps<"div"> & {
  id: string;
  "aria-label": string;
};

export function Popover({ className = "", ...props }: PopoverProps) {
  return (
    <div
      popover="auto"
      role="dialog"
      {...props}
      className={`popover ${className}`.trim()}
    />
  );
}
