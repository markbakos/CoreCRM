import type { ComponentPropsWithoutRef, ReactNode } from "react";

export type FormFieldProps = Omit<
  ComponentPropsWithoutRef<"label">,
  "children"
> & {
  label: string;
  children: ReactNode;
  hint?: string;
  hintId?: string;
};

export function FormField({
  label,
  children,
  hint,
  hintId,
  ...props
}: FormFieldProps) {
  return (
    <label {...props}>
      {label}
      {children}
      {hint && <small id={hintId}>{hint}</small>}
    </label>
  );
}

export type FormSectionProps = ComponentPropsWithoutRef<"section"> & {
  heading: string;
};

export function FormSection({
  heading,
  children,
  className = "",
  ...props
}: FormSectionProps) {
  return (
    <section {...props} className={`form-section ${className}`.trim()}>
      <h3>{heading}</h3>
      {children}
    </section>
  );
}

export type FormPairProps = ComponentPropsWithoutRef<"div">;

export function FormPair({ className = "", ...props }: FormPairProps) {
  return <div {...props} className={`form-pair ${className}`.trim()} />;
}
