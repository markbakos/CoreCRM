import type { ComponentPropsWithoutRef, ReactNode } from "react";

export type FormFieldProps = Omit<
  ComponentPropsWithoutRef<"label">,
  "children"
> & {
  label: string;
  children: ReactNode;
  hint?: string;
};

export function FormField({ label, children, hint, ...props }: FormFieldProps) {
  return (
    <label {...props}>
      {label}
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
