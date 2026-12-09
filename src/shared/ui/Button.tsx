import type { ComponentProps } from "react";

type ButtonVariant = "default" | "primary" | "text";
type ButtonSize = "sm" | "md" | "lg";

const variantClass: Record<ButtonVariant, string> = {
  default: "",
  primary: "ui-button-primary",
  text: "ui-button-text",
};
const sizeClass: Record<ButtonSize, string> = {
  sm: "ui-size-sm",
  md: "",
  lg: "ui-size-lg",
};

/** Class names for anything that must look like a button (see ButtonLink). */
export function buttonClasses(
  variant: ButtonVariant,
  size: ButtonSize,
  className = "",
) {
  return [variantClass[variant], sizeClass[size], className]
    .filter(Boolean)
    .join(" ");
}

type ButtonProps = ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

export function Button({
  variant = "default",
  size = "md",
  className,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClasses(variant, size, className) || undefined}
      {...props}
    />
  );
}

type IconButtonProps = Omit<ButtonProps, "aria-label" | "variant"> & {
  "aria-label": string;
};

export function IconButton({
  className,
  size = "md",
  ...props
}: IconButtonProps) {
  return (
    <Button
      size={size}
      className={`ui-icon-button ${className ?? ""}`.trim()}
      {...props}
    />
  );
}
