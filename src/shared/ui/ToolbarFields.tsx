import type { ComponentPropsWithoutRef, ReactNode } from "react";
import "./toolbar-fields.css";

type CheckboxFieldProps = Omit<ComponentPropsWithoutRef<"input">, "type"> & {
  label: string;
};

/** A checkbox and its text in one click target, sized for toolbars and filter rows. */
export function CheckboxField({ label, ...props }: CheckboxFieldProps) {
  return (
    <label className="ui-checkbox-field">
      <input type="checkbox" {...props} />
      {label}
    </label>
  );
}

type InlineFieldProps = {
  /** Visible text before the control. Leave out when an icon explains it and the control has an aria-label. */
  label?: string;
  icon?: ReactNode;
  children: ReactNode;
};

/** A compact label and control on one line, for filters and sorting. */
export function InlineField({ label, icon, children }: InlineFieldProps) {
  return (
    <label className="ui-inline-field">
      {icon}
      {label}
      {children}
    </label>
  );
}
