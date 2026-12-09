import type { ComponentPropsWithoutRef, ReactNode } from "react";
import "./radio-card.css";

type RadioCardGroupProps = ComponentPropsWithoutRef<"fieldset"> & {
  legend: string;
};

/** A group of options that each need a sentence of explanation. */
export function RadioCardGroup({
  legend,
  className,
  children,
  ...props
}: RadioCardGroupProps) {
  return (
    <fieldset className={`ui-radio-group ${className ?? ""}`.trim()} {...props}>
      <legend>{legend}</legend>
      {children}
    </fieldset>
  );
}

type RadioCardProps = Omit<
  ComponentPropsWithoutRef<"input">,
  "type" | "children"
> & {
  title: string;
  description?: ReactNode;
};

/** One option. The whole card is the click target. */
export function RadioCard({ title, description, ...props }: RadioCardProps) {
  return (
    <label className="ui-radio-card">
      <input type="radio" {...props} />
      <span>
        <strong>{title}</strong>
        {description && <small>{description}</small>}
      </span>
    </label>
  );
}
