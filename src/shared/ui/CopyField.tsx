import { useId, useState, type ComponentPropsWithoutRef } from "react";
import { copyText } from "../lib/copyText";
import { Button } from "./Button";
import "./copy-field.css";

type CopyFieldProps = Omit<
  ComponentPropsWithoutRef<"input">,
  "value" | "readOnly" | "type"
> & {
  label: string;
  value: string;
  hint?: string;
};

/** A read-only value with a Copy button, for things shown once such as a new key. Selecting the text works when copying is refused. */
export function CopyField({
  label,
  value,
  hint,
  className,
  ...props
}: CopyFieldProps) {
  const id = useId();
  const [result, setResult] = useState<"copied" | "refused" | null>(null);
  return (
    <div className={`ui-copy-field ${className ?? ""}`.trim()}>
      <label htmlFor={id}>{label}</label>
      <div className="ui-copy-field-row">
        <input
          {...props}
          id={id}
          type="text"
          readOnly
          value={value}
          spellCheck={false}
          autoComplete="off"
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button
          onClick={async () =>
            setResult((await copyText(value)) ? "copied" : "refused")
          }
        >
          Copy
        </Button>
      </div>
      {hint && <small>{hint}</small>}
      <small role="status" className="ui-copy-field-result">
        {result === "copied" && "Copied."}
        {result === "refused" && "Could not copy. Select the text and copy it."}
      </small>
    </div>
  );
}
