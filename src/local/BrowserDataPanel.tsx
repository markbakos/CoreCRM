import { useState } from "react";
import { saveFile } from "../shared/lib/saveFile";
import { Button } from "../shared/ui/Button";
import { createBackup, eraseLocalData, restoreBackup } from "./database";
import { Hint, Notice } from "../shared/ui/Notice";
import { Actions, Section } from "../shared/ui/Stack";
import { FileButton } from "../shared/ui/FileButton";

// Backup, restore and erase for the data kept in this browser.
export default function BrowserDataPanel() {
  const [message, setMessage] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function run(work: () => Promise<string | void>) {
    setIsBusy(true);
    setMessage(null);
    try {
      const done = await work();
      if (done) setMessage({ kind: "ok", text: done });
    } catch (error) {
      setMessage({
        kind: "error",
        text: error instanceof Error ? error.message : "That did not work.",
      });
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <Section aria-labelledby="browser-data-title">
      <h2 id="browser-data-title">Your data in this browser</h2>
      <Hint>
        Everything is stored in this browser on this device. Clearing site data,
        using a private window or switching browsers loses it, so download a
        backup now and then. To move to a shared server later, download the
        companies and contacts above and import them there.
      </Hint>
      {message && (
        <Notice variant={message.kind === "error" ? "error" : "success"}>
          {message.text}
        </Notice>
      )}
      <Actions>
        <Button
          disabled={isBusy}
          onClick={() =>
            void run(async () => {
              saveFile(
                await createBackup(),
                `corecrm-backup-${new Date().toISOString().slice(0, 10)}.tar.gz`,
              );
              return "Backup downloaded.";
            })
          }
        >
          Download a full backup
        </Button>
        <FileButton
          label="Restore from a backup"
          accept=".gz,.tgz,application/gzip"
          isDisabled={isBusy}
          onFile={(file) => {
            if (
              !window.confirm(
                "This replaces everything in this browser with the backup. Continue?",
              )
            )
              return;
            void run(async () => {
              await restoreBackup(file);
              window.location.reload();
            });
          }}
        />
        <Button
          disabled={isBusy}
          onClick={() => {
            if (
              !window.confirm(
                "Erase everything saved in this browser? This cannot be undone.",
              )
            )
              return;
            void run(async () => {
              await eraseLocalData();
              window.location.reload();
            });
          }}
        >
          Erase everything
        </Button>
      </Actions>
    </Section>
  );
}
