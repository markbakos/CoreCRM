import type { ComponentProps } from "react";
import { buttonClasses } from "./Button";

type ButtonLinkProps = ComponentProps<"a"> & {
  variant?: "default" | "primary";
  size?: "sm" | "md" | "lg";
};

/** Navigation that looks like a button. Use Button for actions. */
export function ButtonLink({
  variant = "default",
  size = "md",
  className,
  ...props
}: ButtonLinkProps) {
  return (
    <a
      className={`ui-button-link ${buttonClasses(variant, size, className)}`.trim()}
      {...props}
    />
  );
}
