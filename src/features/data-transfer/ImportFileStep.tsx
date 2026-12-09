import type { ParsedCsv } from "../../shared/lib/csv";
import { Button } from "../../shared/ui/Button";
import type { ImportKind } from "./mapping";
import { Hint, Notice } from "../../shared/ui/Notice";
import { Actions, Stack } from "../../shared/ui/Stack";
import { RadioCard, RadioCardGroup } from "../../shared/ui/RadioCard";
import { FormField } from "../../shared/ui/FormField";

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
    <Stack as="section" aria-labelledby="import-title">
      <h2 id="import-title">Import from a spreadsheet</h2>
      <Hint>
        Export your sheet as CSV from Excel, Google Sheets or your old CRM. The
        first row must be the column names. Nothing is saved until you confirm.
      </Hint>
      <RadioCardGroup legend="What are you importing?">
        {kindOptions.map((option) => (
          <RadioCard
            key={option.kind}
            name="import-kind"
            title={option.title}
            description={option.hint}
            checked={kind === option.kind}
            onChange={() => onKindChange(option.kind)}
          />
        ))}
      </RadioCardGroup>
      <FormField label="CSV file">
        <input
          type="file"
          accept=".csv,text/csv,.txt"
          onChange={(event) => onFileChosen(event.target.files?.[0])}
        />
      </FormField>
      {fileError && <Notice variant="error">{fileError}</Notice>}
      {loaded && (
        <p role="status">
          {loaded.fileName}: {loaded.csv.rows.length} rows,{" "}
          {loaded.csv.header.length} columns.
        </p>
      )}
      <Actions>
        <Button variant="primary" disabled={!loaded} onClick={onContinue}>
          Continue
        </Button>
      </Actions>
    </Stack>
  );
}
