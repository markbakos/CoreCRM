import { useState, type ComponentPropsWithoutRef } from "react";
import { copyText } from "../lib/copyText";
import { Button } from "./Button";
import "./code-block.css";

type CodeBlockProps = Omit<ComponentPropsWithoutRef<"figure">, "children"> & {
  /** What the code is for, such as "Claude Code". Names the block for screen readers. */
  title: string;
  code: string;
};

/** A titled block of code or commands that scrolls sideways and can be copied. */
export function CodeBlock({
  title,
  code,
  className,
  ...props
}: CodeBlockProps) {
  const [result, setResult] = useState<"copied" | "refused" | null>(null);
  return (
    <figure className={`ui-code-block ${className ?? ""}`.trim()} {...props}>
      <figcaption>
        <span>{title}</span>
        <Button
          size="sm"
          aria-label={`Copy ${title}`}
          onClick={async () =>
            setResult((await copyText(code)) ? "copied" : "refused")
          }
        >
          Copy
        </Button>
      </figcaption>
      {/* A scrollable region has to be reachable by keyboard. */}
      <pre tabIndex={0} role="region" aria-label={title}>
        <code>{code}</code>
      </pre>
      <small role="status">
        {result === "copied" && "Copied."}
        {result === "refused" && "Could not copy. Select the text and copy it."}
      </small>
    </figure>
  );
}
