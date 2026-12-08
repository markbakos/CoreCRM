import type { ComponentProps } from "react";
export type RootProps = ComponentProps<"button">;
export function Root({ className = "", type = "button", ...props }: RootProps) {
  return (
    <button
      type={type}
      className={`action-card ${className}`.trim()}
      {...props}
    />
  );
}
export function Header({ className = "", ...props }: ComponentProps<"span">) {
  return (
    <span className={`action-card-header ${className}`.trim()} {...props} />
  );
}
export function Title({ className = "", ...props }: ComponentProps<"strong">) {
  return (
    <strong className={`action-card-title ${className}`.trim()} {...props} />
  );
}
export function Value({ className = "", ...props }: ComponentProps<"span">) {
  return (
    <span className={`action-card-value ${className}`.trim()} {...props} />
  );
}
export function Metadata({ className = "", ...props }: ComponentProps<"span">) {
  return (
    <span className={`action-card-metadata ${className}`.trim()} {...props} />
  );
}
export function Footer({ className = "", ...props }: ComponentProps<"span">) {
  return (
    <span className={`action-card-footer ${className}`.trim()} {...props} />
  );
}

export type FrameProps = ComponentProps<"div">;
export function Frame({ className = "", ...props }: FrameProps) {
  return <div {...props} className={`action-card-frame ${className}`.trim()} />;
}
export type ActionsProps = ComponentProps<"div">;
export function Actions({ className = "", ...props }: ActionsProps) {
  return (
    <div {...props} className={`action-card-actions ${className}`.trim()} />
  );
}
