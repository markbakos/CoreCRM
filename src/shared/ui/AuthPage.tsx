import type { ComponentPropsWithoutRef } from "react";
import "./auth.css";

/** Full-page frame for sign-in, setup and invitation screens. */
export function AuthPage({
  className,
  ...props
}: ComponentPropsWithoutRef<"main">) {
  return (
    <main className={`ui-auth-page ${className ?? ""}`.trim()} {...props} />
  );
}

/** The centred column inside an AuthPage: a title, then a Stack of content. */
export function AuthPanel({
  className,
  ...props
}: ComponentPropsWithoutRef<"section">) {
  return (
    <section className={`ui-auth-panel ${className ?? ""}`.trim()} {...props} />
  );
}
