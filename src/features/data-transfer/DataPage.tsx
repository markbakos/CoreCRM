import { ArrowUpDown } from "lucide-react";
import { PageHeading } from "../../shared/ui/PageHeading";
import { exportUrl } from "./api";
import { ImportWizard } from "./ImportWizard";

export type DataPageProps = {
  workspaceId: string;
  onImported: () => void;
};

export function DataPage({ workspaceId, onImported }: DataPageProps) {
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
          <div className="settings-actions">
            <a
              className="button-link"
              href={exportUrl(workspaceId, "companies")}
              download
            >
              Download companies
            </a>
            <a
              className="button-link"
              href={exportUrl(workspaceId, "contacts")}
              download
            >
              Download contacts
            </a>
          </div>
        </section>
      </div>
    </>
  );
}
