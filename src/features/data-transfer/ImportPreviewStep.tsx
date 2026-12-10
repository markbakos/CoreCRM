import { Button } from "../../shared/ui/Button";
import { saveCsv } from "../../shared/lib/saveFile";
import type { DuplicateRule, ImportMode, ImportReport } from "./api";
import { kindLabel, type ImportKind, type ImportRow } from "./mapping";
import { buildProblemReport } from "./problemReport";
import type { LoadedFile } from "./ImportFileStep";
import { Hint, Notice } from "../../shared/ui/Notice";
import { Actions, Stack } from "../../shared/ui/Stack";
import { TableScroll } from "../../shared/ui/TableScroll";
import { RadioCard, RadioCardGroup } from "../../shared/ui/RadioCard";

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

const modeOptions = [
  {
    value: "create",
    title: "Add new records",
    hint: "Rows that match something you already have are handled below.",
  },
  {
    value: "update",
    title: "Update records I already have",
    hint: "Matches on email for contacts, and website or name for companies. Empty cells never erase anything.",
  },
  {
    value: "upsert",
    title: "Update existing and add new",
    hint: "Matching rows change the record; the rest are added.",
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
  mode: ImportMode;
  isImporting: boolean;
  onDuplicatesChange: (rule: DuplicateRule) => void;
  onModeChange: (mode: ImportMode) => void;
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
  mode,
  isImporting,
  onDuplicatesChange,
  onModeChange,
  onBack,
  onConfirm,
}: ImportPreviewStepProps) {
  const held = report ? report.rows.filter((row) => "reason" in row) : [];
  const changes = report ? report.create + report.update : 0;
  return (
    <Stack as="section" aria-labelledby="import-title">
      <h2 id="import-title">Check before importing</h2>
      {error && <Notice variant="error">{error}</Notice>}
      {!report && !error && (
        <p role="status">Checking {loaded.csv.rows.length} rows…</p>
      )}
      {report && (
        <>
          <p role="status">
            {report.create} to add,{" "}
            {mode === "create"
              ? `${report.duplicate} already exist`
              : `${report.update} to update, ${report.missing} not found, ${report.duplicate} repeated in the file`}
            , {report.invalid} with problems
            {report.companiesToCreate
              ? `; ${report.companiesToCreate} new companies will be created`
              : ""}
            .
          </p>
          <RadioCardGroup legend="What should the import do?">
            {modeOptions.map((option) => (
              <RadioCard
                key={option.value}
                name="import-mode"
                title={option.title}
                description={option.hint}
                checked={mode === option.value}
                onChange={() => onModeChange(option.value)}
              />
            ))}
          </RadioCardGroup>
          {mode === "create" && (
            <RadioCardGroup legend="Rows that already exist">
              {duplicateOptions.map((option) => (
                <RadioCard
                  key={option.value}
                  name="duplicates"
                  title={option.title}
                  description={option.hint}
                  checked={duplicates === option.value}
                  onChange={() => onDuplicatesChange(option.value)}
                />
              ))}
            </RadioCardGroup>
          )}
          {held.length > 0 && (
            <TableScroll>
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
                      <td>{String(rows[row.index]?.name ?? "")}</td>
                      <td>{"reason" in row ? row.reason : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScroll>
          )}
          {held.length > shownHeldRows && (
            <Hint>
              Showing the first {shownHeldRows} of {held.length}.
            </Hint>
          )}
        </>
      )}
      <Actions>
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
          disabled={isImporting || !report || changes === 0}
          onClick={onConfirm}
        >
          {isImporting
            ? "Importing…"
            : mode === "create"
              ? `Import ${report?.create ?? 0} ${kindLabel[kind]}`
              : `Import: add ${report?.create ?? 0}, update ${report?.update ?? 0}`}
        </Button>
      </Actions>
    </Stack>
  );
}
