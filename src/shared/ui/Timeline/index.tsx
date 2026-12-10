import type { ComponentPropsWithoutRef, ReactNode } from "react";
import "./timeline.css";

/** A list of things that happened, newest first. Content is supplied by the caller. */
export function Root({ className, ...props }: ComponentPropsWithoutRef<"ol">) {
  return <ol className={`ui-timeline ${className ?? ""}`.trim()} {...props} />;
}

type ItemProps = ComponentPropsWithoutRef<"li"> & {
  /** A small icon that says what kind of event this is. */
  marker?: ReactNode;
};

export function Item({ marker, className, children, ...props }: ItemProps) {
  return (
    <li className={`ui-timeline-item ${className ?? ""}`.trim()} {...props}>
      <span className="ui-timeline-marker" aria-hidden="true">
        {marker}
      </span>
      <div className="ui-timeline-content">{children}</div>
    </li>
  );
}

/** The line above the body: who, what, and when. */
export function Header({
  className,
  ...props
}: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      className={`ui-timeline-header ${className ?? ""}`.trim()}
      {...props}
    />
  );
}

export function Time({
  className,
  ...props
}: ComponentPropsWithoutRef<"time">) {
  return (
    <time className={`ui-timeline-time ${className ?? ""}`.trim()} {...props} />
  );
}

export function Body({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return (
    <div className={`ui-timeline-body ${className ?? ""}`.trim()} {...props} />
  );
}
