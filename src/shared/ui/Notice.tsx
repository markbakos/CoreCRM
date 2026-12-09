import type { ComponentPropsWithoutRef } from "react";
import "./feedback.css";

type NoticeProps = ComponentPropsWithoutRef<"div"> & {
  variant?: "error" | "warning" | "success" | "info";
  /** Set when the notice sits directly in a page region, so it lines up with the page's edge. */
  isPageLevel?: boolean;
};

/** A message about what just happened. Errors are announced at once; the rest politely. */
export function Notice({
  variant = "info",
  isPageLevel = false,
  className,
  role,
  ...props
}: NoticeProps) {
  return (
    <div
      role={role ?? (variant === "error" ? "alert" : "status")}
      className={`ui-notice ui-notice-${variant} ${isPageLevel ? "ui-notice-page" : ""} ${className ?? ""}`.trim()}
      {...props}
    />
  );
}

/** Muted help text under a field or heading. */
export function Hint({ className, ...props }: ComponentPropsWithoutRef<"p">) {
  return <p className={`ui-hint ${className ?? ""}`.trim()} {...props} />;
}

/** A line for loading and empty states inside a region. */
export function StatusMessage({
  className,
  ...props
}: ComponentPropsWithoutRef<"p">) {
  return (
    <p
      role="status"
      className={`ui-status-message ${className ?? ""}`.trim()}
      {...props}
    />
  );
}
