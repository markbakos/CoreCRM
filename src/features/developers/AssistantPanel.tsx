import { useId, useState } from "react";
import { Button } from "../../shared/ui/Button";
import { CodeBlock } from "../../shared/ui/CodeBlock";
import { CopyField } from "../../shared/ui/CopyField";
import { Form, FormField } from "../../shared/ui/FormField";
import { Hint, Notice } from "../../shared/ui/Notice";
import { Actions, Section, Stack } from "../../shared/ui/Stack";
import { assistantSetups, checkConnection, mcpUrl, type McpCheck } from "./mcp";

/** How to connect an AI assistant to this workspace, and a check that a key works. */
export function AssistantPanel() {
  const origin = window.location.origin;
  const [key, setKey] = useState("");
  const [result, setResult] = useState<McpCheck | string | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const titleId = useId();

  async function handleCheck() {
    setIsChecking(true);
    setResult(null);
    try {
      setResult(await checkConnection(origin, key));
    } catch (failure) {
      setResult(
        failure instanceof Error ? failure.message : "Could not connect.",
      );
    } finally {
      setIsChecking(false);
    }
  }

  return (
    <Section aria-labelledby={titleId}>
      <h2 id={titleId}>Connect an assistant</h2>
      <Hint>
        Assistants such as Claude can read and, with a key that allows it,
        change your CRM data through the same keys and access as the API. Make a
        key above (tick “A person approves its changes first” if you want to
        review what it changes), then paste it into the settings below in place
        of <code>YOUR_KEY</code>.
      </Hint>
      <CopyField label="Server address" value={mcpUrl(origin)} />
      <Stack gap="sm">
        {assistantSetups(origin, "YOUR_KEY").map((setup) => (
          <CodeBlock key={setup.id} title={setup.title} code={setup.code} />
        ))}
      </Stack>
      <Form
        aria-label="Check a key with the assistant connector"
        onSubmit={(event) => {
          event.preventDefault();
          void handleCheck();
        }}
      >
        <h3>Check that a key works</h3>
        <FormField
          label="Key to check"
          hint="It is sent only to this server, and not kept."
        >
          <input
            type="password"
            autoComplete="off"
            required
            value={key}
            onChange={(event) => setKey(event.target.value)}
          />
        </FormField>
        {result && typeof result === "string" && (
          <Notice variant="error">{result}</Notice>
        )}
        {result && typeof result !== "string" && (
          <Notice variant="success">
            Connected. This key is offered {result.tools} tools,{" "}
            {result.resources} resources and {result.prompts} prompts.
          </Notice>
        )}
        <Actions>
          <Button type="submit" variant="primary" disabled={isChecking}>
            {isChecking ? "Checking…" : "Check connection"}
          </Button>
        </Actions>
      </Form>
    </Section>
  );
}
