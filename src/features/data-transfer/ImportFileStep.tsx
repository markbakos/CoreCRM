import type { ParsedCsv } from "../../shared/lib/csv";
import { Button } from "../../shared/ui/Button";
import type { ImportKind } from "./mapping";

export type LoadedFile = { fileName: string; csv: ParsedCsv };

const kindOptions = [
  {
    kind: "contacts",
    title: "People (contacts)",
    hint: "Name, email, phone, job title and the company they work at.",
  },
  {
    kind: "companies",
    title: "Companies",
    hint: "Name, website, industry and notes.",
  },
] as const;

type ImportFileStepProps = {
  kind: ImportKind;
  loaded: LoadedFile | null;
  fileError: string | null;
  onKindChange: (kind: ImportKind) => void;
  onFileChosen: (file: File | undefined) => void;
  onContinue: () => void;
};

export function ImportFileStep({
  kind,
  loaded,
  fileError,
  onKindChange,
  onFileChosen,
  onContinue,
}: ImportFileStepProps) {
  return (
    <section aria-labelledby="import-title" className="settings-form">
      <h2 id="import-title">Import from a spreadsheet</h2>
      <p className="field-hint">
        Export your sheet as CSV from Excel, Google Sheets or your old CRM. The
        first row must be the column names. Nothing is saved until you confirm.
      </p>
      <fieldset className="template-choice">
        <legend>What are you importing?</legend>
        {kindOptions.map((option) => (
          <label key={option.kind}>
            <input
              type="radio"
              name="import-kind"
              checked={kind === option.kind}
              onChange={() => onKindChange(option.kind)}
            />
            <span>
              <strong>{option.title}</strong>
              <small>{option.hint}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <label>
        CSV file
        <input
          type="file"
          accept=".csv,text/csv,.txt"
          onChange={(event) => onFileChosen(event.target.files?.[0])}
        />
      </label>
      {fileError && (
        <p role="alert" className="error">
          {fileError}
        </p>
      )}
      {loaded && (
        <p role="status">
          {loaded.fileName}: {loaded.csv.rows.length} rows,{" "}
          {loaded.csv.header.length} columns.
        </p>
      )}
      <div className="settings-actions">
        <Button variant="primary" disabled={!loaded} onClick={onContinue}>
          Continue
        </Button>
      </div>
    </section>
  );
}
