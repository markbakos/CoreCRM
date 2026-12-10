import { ArrowUpDown } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "../../shared/ui/Button";
import { saveFile } from "../../shared/lib/saveFile";
import { PageHeading } from "../../shared/ui/PageHeading";
import { fetchExport } from "./api";
import { ImportWizard } from "./ImportWizard";
import { WorkspaceTransfer } from "./WorkspaceTransfer";
import { Hint, Notice } from "../../shared/ui/Notice";
import { Actions, Section, Stack } from "../../shared/ui/Stack";
import { Surface } from "../../shared/ui/Surface";

type DataPageProps = {
  workspaceId: string;
  /** Saving and loading a whole workspace is for owners and admins. */
  canMoveWorkspace: boolean;
  onImported: () => void;
  // Extra controls for where the data lives, e.g. backup of browser storage.
  storagePanel?: ReactNode;
};

export function DataPage({
  workspaceId,
  canMoveWorkspace,
  onImported,
  storagePanel,
}: DataPageProps) {
  const [exportError, setExportError] = useState<string | null>(null);

  async function handleDownload(kind: "companies" | "contacts") {
    setExportError(null);
    try {
      saveFile(await fetchExport(workspaceId, kind), `${kind}.csv`);
    } catch {
      setExportError("The export could not be created. Try again.");
    }
  }

  return (
    <>
      <PageHeading
        title="Import and export"
        icon={<ArrowUpDown size={18} aria-hidden="true" />}
      />
      <Surface measure="form">
        <Stack gap="lg">
          <ImportWizard workspaceId={workspaceId} onImported={onImported} />
          <Section aria-labelledby="export-title">
            <h2 id="export-title">Export</h2>
            <Hint>
              Download everything in the workspace as CSV, including archived
              records. Spreadsheet formulas in your data are neutralised with a
              leading apostrophe.
            </Hint>
            {exportError && <Notice variant="error">{exportError}</Notice>}
            <Actions>
              <Button onClick={() => void handleDownload("companies")}>
                Download companies
              </Button>
              <Button onClick={() => void handleDownload("contacts")}>
                Download contacts
              </Button>
            </Actions>
          </Section>
          {canMoveWorkspace && (
            <WorkspaceTransfer
              workspaceId={workspaceId}
              onImported={onImported}
            />
          )}
          {storagePanel}
        </Stack>
      </Surface>
    </>
  );
}
