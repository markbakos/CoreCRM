import type { ComponentProps } from "react";
export type AvatarProps = Omit<ComponentProps<"span">, "children"> & {
  name: string;
  variant?: "person" | "organization";
};
export function Avatar({
  name,
  variant = "person",
  className = "",
  ...props
}: AvatarProps) {
  const initials =
    variant === "person"
      ? name
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((word) => word[0] ?? "")
          .join("")
      : name.trim().slice(0, 1);
  return (
    <span
      className={`avatar avatar-${variant} ${variant === "organization" ? `tone-${name.length % 4}` : ""} ${className}`.trim()}
      title={name}
      {...props}
    >
      {initials || "?"}
    </span>
  );
}
