import type { ReactNode } from "react";
import { Button } from "./Button";
import { Actions } from "./Stack";
import { Notice } from "./Notice";
import "./feedback.css";

type EmptyStateProps = {
  /** Optional decorative icon above the title. */
  icon?: ReactNode;
  title: string;
  description?: string;
  /** The one thing to do about it, usually a Button. */
  children?: ReactNode;
};

/** Shown when a collection has nothing in it yet. */
export function EmptyState({
  icon,
  title,
  description,
  children,
}: EmptyStateProps) {
  return (
    <section className="ui-empty-state">
      {icon}
      <h2>{title}</h2>
      {description && <p>{description}</p>}
      {children}
    </section>
  );
}

type ErrorStateProps = {
  message: string;
  onRetry: () => void;
  /** Extra recovery actions next to Retry. */
  children?: ReactNode;
};

/** A failed load, with the way to try again. */
export function ErrorState({ message, onRetry, children }: ErrorStateProps) {
  return (
    <div className="ui-error-state">
      <Notice variant="error">{message}</Notice>
      <Actions>
        <Button onClick={onRetry}>Retry</Button>
        {children}
      </Actions>
    </div>
  );
}
