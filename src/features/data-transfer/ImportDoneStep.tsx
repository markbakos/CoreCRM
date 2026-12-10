import { Button } from "../../shared/ui/Button";
import { saveCsv } from "../../shared/lib/saveFile";
import type { ImportReport } from "./api";
import { kindLabel, type ImportKind } from "./mapping";
import { buildProblemReport } from "./problemReport";
import type { LoadedFile } from "./ImportFileStep";
import { Actions, Stack } from "../../shared/ui/Stack";
import { ButtonLink } from "../../shared/ui/ButtonLink";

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
  const leftOut = report.duplicate + report.invalid + report.missing;
  return (
    <Stack as="section" aria-labelledby="import-title">
      <h2 id="import-title">Import finished</h2>
      <p role="status">
        Added {report.created} {kindLabel[kind]}
        {report.updated ? ` and updated ${report.updated}` : ""}
        {report.companiesCreated
          ? ` and ${report.companiesCreated} new companies`
          : ""}
        .{leftOut > 0 ? ` ${leftOut} rows were left out.` : ""}
      </p>
      <Actions>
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
        <ButtonLink href={`#${kind}?workspace=${workspaceId}`}>
          View {kindLabel[kind]}
        </ButtonLink>
        <Button onClick={onRestart}>Import another file</Button>
      </Actions>
    </Stack>
  );
}
