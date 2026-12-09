import { ArrowUpDown } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "../../shared/ui/Button";
import { PageHeading } from "../../shared/ui/PageHeading";
import { exportUrl } from "./api";
import { ImportWizard } from "./ImportWizard";

export type DataPageProps = {
  workspaceId: string;
  onImported: () => void;
  // Extra controls for where the data lives, e.g. backup of browser storage.
  storagePanel?: ReactNode;
};

function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function DataPage({
  workspaceId,
  onImported,
  storagePanel,
}: DataPageProps) {
  const [exportError, setExportError] = useState<string | null>(null);

  async function download(kind: "companies" | "contacts") {
    setExportError(null);
    try {
      const response = await fetch(exportUrl(workspaceId, kind), {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) throw new Error();
      saveFile(await response.blob(), `${kind}.csv`);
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
      <div className="settings-surface">
        <ImportWizard workspaceId={workspaceId} onImported={onImported} />
        <section
          aria-labelledby="export-title"
          className="settings-form settings-block"
        >
          <h2 id="export-title">Export</h2>
          <p className="field-hint">
            Download everything in the workspace as CSV, including archived
            records. Spreadsheet formulas in your data are neutralised with a
            leading apostrophe.
          </p>
          {exportError && (
            <p role="alert" className="error">
              {exportError}
            </p>
          )}
          <div className="settings-actions">
            <Button onClick={() => void download("companies")}>
              Download companies
            </Button>
            <Button onClick={() => void download("contacts")}>
              Download contacts
            </Button>
          </div>
        </section>
        {storagePanel}
      </div>
    </>
  );
}
