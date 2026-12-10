import type { ComponentPropsWithoutRef } from "react";
import "./checkbox-group.css";

type CheckboxGroupProps = Omit<
  ComponentPropsWithoutRef<"fieldset">,
  "title"
> & {
  legend: string;
};

/** Several `CheckboxField`s that answer one question, such as every region a company sells in. */
export function CheckboxGroup({
  legend,
  children,
  className,
  ...props
}: CheckboxGroupProps) {
  return (
    <fieldset
      {...props}
      className={`ui-checkbox-group ${className ?? ""}`.trim()}
    >
      <legend>{legend}</legend>
      <div className="ui-checkbox-group-options">{children}</div>
    </fieldset>
  );
}
