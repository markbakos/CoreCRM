import type { ComponentPropsWithoutRef } from "react";
import "./panel.css";

/** A bordered group of related content. Do not nest panels. */
export function Panel({
  className,
  ...props
}: ComponentPropsWithoutRef<"div">) {
  return <div className={`ui-panel ${className ?? ""}`.trim()} {...props} />;
}

type FieldGroupProps = ComponentPropsWithoutRef<"fieldset"> & {
  legend: string;
};

/** A panel made of a fieldset, so a group of controls shares a name and can be disabled at once. */
export function FieldGroup({
  legend,
  className,
  children,
  ...props
}: FieldGroupProps) {
  return (
    <fieldset className={`ui-panel ${className ?? ""}`.trim()} {...props}>
      <legend>{legend}</legend>
      {children}
    </fieldset>
  );
}

type ControlListProps = ComponentPropsWithoutRef<"ol"> & {
  /** Use when the order carries meaning, as with pipeline stages. */
  isOrdered?: boolean;
};

/** A list of rows of controls, such as the stages of a pipeline. */
export function ControlList({
  isOrdered = false,
  className,
  ...props
}: ControlListProps) {
  const Tag = isOrdered ? "ol" : "ul";
  return (
    <Tag className={`ui-control-list ${className ?? ""}`.trim()} {...props} />
  );
}

/** One row of controls. The first text field takes the spare width. */
export function ControlRow({
  className,
  ...props
}: ComponentPropsWithoutRef<"li">) {
  return (
    <li className={`ui-control-row ${className ?? ""}`.trim()} {...props} />
  );
}
