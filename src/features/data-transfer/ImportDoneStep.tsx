import { Button } from "../../shared/ui/Button";
import { saveCsv } from "../../shared/lib/saveFile";
import type { ImportReport } from "./api";
import { kindLabel, type ImportKind } from "./mapping";
import { buildProblemReport } from "./problemReport";
import type { LoadedFile } from "./ImportFileStep";

type ImportDoneStepProps = {
  kind: ImportKind;
  workspaceId: string;
  loaded: LoadedFile | null;
  report: ImportReport;
  onRestart: () => void;
};

export function ImportDoneStep({
  kind,
  workspaceId,
  loaded,
  report,
  onRestart,
}: ImportDoneStepProps) {
  const leftOut = report.duplicate + report.invalid;
  return (
    <section aria-labelledby="import-title" className="settings-form">
      <h2 id="import-title">Import finished</h2>
      <p role="status">
        Added {report.created} {kindLabel[kind]}
        {report.companiesCreated
          ? ` and ${report.companiesCreated} new companies`
          : ""}
        .{leftOut > 0 ? ` ${leftOut} rows were left out.` : ""}
      </p>
      <div className="settings-actions">
        {loaded && leftOut > 0 && (
          <Button
            onClick={() =>
              saveCsv(
                buildProblemReport(loaded.csv.header, loaded.csv.rows, report),
                "rows-not-imported.csv",
              )
            }
          >
            Download the rows left out
          </Button>
        )}
        <a className="button-link" href={`#${kind}?workspace=${workspaceId}`}>
          View {kindLabel[kind]}
        </a>
        <Button onClick={onRestart}>Import another file</Button>
      </div>
    </section>
  );
}
