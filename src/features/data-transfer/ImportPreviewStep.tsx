import { Button } from "../../shared/ui/Button";
import { saveCsv } from "../../shared/lib/saveFile";
import type { DuplicateRule, ImportReport } from "./api";
import { kindLabel, type ImportKind, type ImportRow } from "./mapping";
import { buildProblemReport } from "./problemReport";
import type { LoadedFile } from "./ImportFileStep";

const duplicateOptions = [
  {
    value: "skip",
    title: "Skip them",
    hint: "Recommended. Nothing is changed or doubled.",
  },
  {
    value: "import",
    title: "Add them anyway",
    hint: "You will have two of each.",
  },
] as const;

const shownHeldRows = 50;

type ImportPreviewStepProps = {
  kind: ImportKind;
  loaded: LoadedFile;
  rows: readonly ImportRow[];
  report: ImportReport | null;
  error: string | null;
  duplicates: DuplicateRule;
  isImporting: boolean;
  onDuplicatesChange: (rule: DuplicateRule) => void;
  onBack: () => void;
  onConfirm: () => void;
};

export function ImportPreviewStep({
  kind,
  loaded,
  rows,
  report,
  error,
  duplicates,
  isImporting,
  onDuplicatesChange,
  onBack,
  onConfirm,
}: ImportPreviewStepProps) {
  const held = report
    ? report.rows.filter((row) => row.status !== "create")
    : [];
  return (
    <section aria-labelledby="import-title" className="settings-form">
      <h2 id="import-title">Check before importing</h2>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!report && !error && (
        <p role="status">Checking {loaded.csv.rows.length} rows…</p>
      )}
      {report && (
        <>
          <p role="status">
            {report.create} to add, {report.duplicate} already exist,{" "}
            {report.invalid} with problems
            {report.companiesToCreate
              ? `; ${report.companiesToCreate} new companies will be created`
              : ""}
            .
          </p>
          <fieldset className="template-choice">
            <legend>Rows that already exist</legend>
            {duplicateOptions.map((option) => (
              <label key={option.value}>
                <input
                  type="radio"
                  name="duplicates"
                  checked={duplicates === option.value}
                  onChange={() => onDuplicatesChange(option.value)}
                />
                <span>
                  <strong>{option.title}</strong>
                  <small>{option.hint}</small>
                </span>
              </label>
            ))}
          </fieldset>
          {held.length > 0 && (
            <div className="table-scroll">
              <table>
                <caption>Rows that will not be imported</caption>
                <thead>
                  <tr>
                    <th>Row in file</th>
                    <th>Name</th>
                    <th>Why</th>
                  </tr>
                </thead>
                <tbody>
                  {held.slice(0, shownHeldRows).map((row) => (
                    <tr key={row.index}>
                      <td>{row.index + 2}</td>
                      <td>{rows[row.index]?.name ?? ""}</td>
                      <td>{"reason" in row ? row.reason : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {held.length > shownHeldRows && (
            <p className="field-hint">
              Showing the first {shownHeldRows} of {held.length}.
            </p>
          )}
        </>
      )}
      <div className="settings-actions">
        <Button onClick={onBack}>Back</Button>
        {report && held.length > 0 && (
          <Button
            onClick={() =>
              saveCsv(
                buildProblemReport(loaded.csv.header, loaded.csv.rows, report),
                "rows-not-imported.csv",
              )
            }
          >
            Download problem rows
          </Button>
        )}
        <Button
          variant="primary"
          disabled={isImporting || !report || report.create === 0}
          onClick={onConfirm}
        >
          {isImporting
            ? "Importing…"
            : `Import ${report?.create ?? 0} ${kindLabel[kind]}`}
        </Button>
      </div>
    </section>
  );
}
