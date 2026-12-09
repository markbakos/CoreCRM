import type { ComponentPropsWithoutRef, ReactNode } from "react";
import "./form.css";

type FormFieldProps = Omit<ComponentPropsWithoutRef<"label">, "children"> & {
  label: string;
  children: ReactNode;
  hint?: string;
  hintId?: string;
};

/** A label, its control and optional help text, spaced and sized the same everywhere. */
export function FormField({
  label,
  children,
  hint,
  hintId,
  className,
  ...props
}: FormFieldProps) {
  return (
    <label className={`ui-field ${className ?? ""}`.trim()} {...props}>
      {label}
      {children}
      {hint && <small id={hintId}>{hint}</small>}
    </label>
  );
}

type FormProps = ComponentPropsWithoutRef<"form">;

/** A form whose fields and actions are stacked with the standard form spacing. */
export function Form({ className, ...props }: FormProps) {
  return (
    <form
      className={`ui-form ui-stack ui-stack-md ${className ?? ""}`.trim()}
      {...props}
    />
  );
}

type FormSectionProps = ComponentPropsWithoutRef<"section"> & {
  heading: string;
};

/** A titled group of related fields. */
export function FormSection({
  heading,
  children,
  className,
  ...props
}: FormSectionProps) {
  return (
    <section {...props} className={`ui-form-section ${className ?? ""}`.trim()}>
      <h3>{heading}</h3>
      {children}
    </section>
  );
}

type FormPairProps = ComponentPropsWithoutRef<"div">;

/** Two short, closely related fields side by side. */
export function FormPair({ className, ...props }: FormPairProps) {
  return (
    <div {...props} className={`ui-form-pair ${className ?? ""}`.trim()} />
  );
}

type FormRowProps = ComponentPropsWithoutRef<"div">;

/** Fields and the button that submits them on one line, wrapping on narrow screens. */
export function FormRow({ className, ...props }: FormRowProps) {
  return <div {...props} className={`ui-form-row ${className ?? ""}`.trim()} />;
}
