import type { ComponentProps } from "react";
export type ButtonProps = ComponentProps<"button"> & {
  variant?: "default" | "primary" | "text";
};
export function Button({
  variant = "default",
  className = "",
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`${variant === "default" ? "" : variant === "text" ? "text-button" : "primary"} ${className}`.trim()}
      {...props}
    />
  );
}
export type IconButtonProps = Omit<ButtonProps, "aria-label" | "variant"> & {
  "aria-label": string;
};
export function IconButton({ className = "", ...props }: IconButtonProps) {
  return <Button className={`icon-button ${className}`.trim()} {...props} />;
}
