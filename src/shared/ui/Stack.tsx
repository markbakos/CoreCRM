import type { ComponentPropsWithoutRef } from "react";
import "./layout.css";

type StackProps = ComponentPropsWithoutRef<"div"> & {
  /** Space between children: sm 8 px, md 16 px (forms), lg 24 px (sections). */
  gap?: "sm" | "md" | "lg";
  /** Use `section` when the stack is a named region (give it aria-labelledby). */
  as?: "div" | "section";
};

/** Vertical rhythm. Children never carry their own outer margins. */
export function Stack({
  gap = "md",
  as: Tag = "div",
  className,
  ...props
}: StackProps) {
  return (
    <Tag
      className={`ui-stack ui-stack-${gap} ${className ?? ""}`.trim()}
      {...props}
    />
  );
}

type ActionsProps = ComponentPropsWithoutRef<"div"> & {
  align?: "start" | "end";
};

/** A wrapping row of buttons. Put the primary action first when aligned to the start, last when aligned to the end. */
export function Actions({
  align = "start",
  className,
  ...props
}: ActionsProps) {
  return (
    <div
      className={`ui-actions ui-actions-${align} ${className ?? ""}`.trim()}
      {...props}
    />
  );
}

type SectionProps = ComponentPropsWithoutRef<"section">;

/** A part of a settings-style page, set off from the one above by a divider. */
export function Section({ className, ...props }: SectionProps) {
  return (
    <section
      className={`ui-section ui-stack ui-stack-sm ${className ?? ""}`.trim()}
      {...props}
    />
  );
}
