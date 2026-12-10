import { useState } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { saveFile } from "../../shared/lib/saveFile";
import { Button } from "../../shared/ui/Button";
import { FormField } from "../../shared/ui/FormField";
import { Hint, Notice } from "../../shared/ui/Notice";
import { Actions, Section, Stack } from "../../shared/ui/Stack";
import { fetchWorkspaceFile, importWorkspaceFile } from "./api";

type WorkspaceTransferProps = {
  workspaceId: string;
  /** Called after a file was loaded so the rest of the app can refresh. */
  onImported: () => void;
};

const labels: Record<string, string> = {
  companies: "companies",
  contacts: "contacts",
  deals: "deals",
  tasks: "tasks",
  notes: "notes",
  custom_fields: "custom fields",
  tags: "tags",
  views: "shared views",
};

/** Moves a whole workspace between installations, such as from this browser to a server. */
export function WorkspaceTransfer({
  workspaceId,
  onImported,
}: WorkspaceTransferProps) {
  const [file, setFile] = useState<{ name: string; content: unknown } | null>(
    null,
  );
  const [message, setMessage] = useState<{
    variant: "error" | "success";
    text: string;
  } | null>(null);
  const { isPending, submit } = useAsyncSubmit();

  async function handleDownload() {
    setMessage(null);
    try {
      saveFile(await fetchWorkspaceFile(workspaceId), "corecrm-workspace.json");
    } catch (error) {
      setMessage({
        variant: "error",
        text: error instanceof Error ? error.message : "The export failed.",
      });
    }
  }

  async function handleFile(chosen: File | undefined) {
    setMessage(null);
    setFile(null);
    if (!chosen) return;
    try {
      setFile({ name: chosen.name, content: JSON.parse(await chosen.text()) });
    } catch {
      setMessage({
        variant: "error",
        text: "That file is not a CoreCRM workspace file.",
      });
    }
  }

  async function handleImport() {
    if (!file) return;
    setMessage(null);
    await submit(async () => {
      try {
        const { imported } = await importWorkspaceFile(
          workspaceId,
          file.content,
        );
        const summary = Object.entries(imported)
          .filter(([name, count]) => count > 0 && labels[name])
          .map(([name, count]) => `${count} ${labels[name]}`)
          .join(", ");
        setMessage({
          variant: "success",
          text: `Loaded the workspace file${summary ? `: ${summary}` : ""}.`,
        });
        setFile(null);
        onImported();
        return true;
      } catch (error) {
        setMessage({
          variant: "error",
          text:
            error instanceof Error
              ? error.message
              : "The file could not be loaded. Nothing was changed.",
        });
        return false;
      }
    });
  }

  return (
    <Section aria-labelledby="workspace-file-title">
      <h2 id="workspace-file-title">Move a whole workspace</h2>
      <Hint>
        A workspace file holds everything: settings, pipelines, custom fields,
        tags, companies, contacts, deals, tasks, notes, history and shared
        views. Use it to move from this browser to a server, or to keep a full
        copy. People are not carried over; their work is attributed to whoever
        loads the file.
      </Hint>
      {message && <Notice variant={message.variant}>{message.text}</Notice>}
      <Stack gap="sm">
        <Actions>
          <Button onClick={() => void handleDownload()}>
            Download workspace file
          </Button>
        </Actions>
        <FormField
          label="Load a workspace file"
          hint="Only an empty workspace can be loaded into. Nothing is saved if anything in the file is wrong."
        >
          <input
            type="file"
            accept=".json,application/json"
            disabled={isPending}
            onChange={(event) => void handleFile(event.target.files?.[0])}
          />
        </FormField>
        {file && (
          <Actions>
            <Button
              variant="primary"
              disabled={isPending}
              onClick={() => void handleImport()}
            >
              {isPending ? "Loading…" : `Load ${file.name}`}
            </Button>
          </Actions>
        )}
      </Stack>
    </Section>
  );
}
