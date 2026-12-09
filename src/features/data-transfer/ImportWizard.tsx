import { useEffect, useMemo, useState } from "react";
import { parseCsv, type ParsedCsv } from "../../shared/lib/csv";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { Button } from "../../shared/ui/Button";
import {
  maxImportBytes,
  maxImportRows,
  submitImport,
  type DuplicateRule,
  type ImportReport,
} from "./api";
import {
  applyMapping,
  autoMap,
  fieldSpecs,
  missingRequired,
  type ImportKind,
} from "./mapping";
import { buildProblemReport } from "./problemReport";

const kindLabel = { companies: "companies", contacts: "contacts" } as const;

export type ImportWizardProps = {
  workspaceId: string;
  // Called after rows were created so the rest of the app can refresh.
  onImported: () => void;
};

type Loaded = { fileName: string; csv: ParsedCsv };

function download(name: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ImportWizard({ workspaceId, onImported }: ImportWizardProps) {
  const [kind, setKind] = useState<ImportKind>("contacts");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<Record<string, number | null>>({});
  const [duplicates, setDuplicates] = useState<DuplicateRule>("skip");
  const [step, setStep] = useState<"file" | "map" | "preview" | "done">("file");
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();

  const rows = useMemo(
    () => (loaded ? applyMapping(kind, loaded.csv.rows, mapping) : []),
    [kind, loaded, mapping],
  );

  // The preview is recomputed whenever the mapping or duplicate choice changes.
  useEffect(() => {
    if (step !== "preview") return;
    const controller = new AbortController();
    setError(null);
    submitImport(
      workspaceId,
      kind,
      rows,
      { dryRun: true, duplicates },
      controller.signal,
    ).then(
      (next) => {
        if (!controller.signal.aborted) setReport(next);
      },
      (failure: unknown) => {
        if (!controller.signal.aborted)
          setError(
            failure instanceof Error
              ? failure.message
              : "Could not check the file.",
          );
      },
    );
    return () => controller.abort();
  }, [step, workspaceId, kind, rows, duplicates]);

  async function chooseFile(file: File | undefined) {
    setFileError(null);
    setLoaded(null);
    if (!file) return;
    if (file.size > maxImportBytes)
      return setFileError(
        "That file is larger than 1 MB. Split it into smaller files.",
      );
    try {
      const csv = parseCsv(await file.text());
      if (csv.header.length === 0 || csv.rows.length === 0)
        return setFileError(
          "The file has no data rows. The first row must be the column names.",
        );
      if (csv.rows.length > maxImportRows)
        return setFileError(
          `The file has ${csv.rows.length} rows. Import up to ${maxImportRows} at a time.`,
        );
      setLoaded({ fileName: file.name, csv });
      setMapping(autoMap(kind, csv.header));
    } catch (failure) {
      setFileError(
        failure instanceof Error
          ? failure.message
          : "That file could not be read.",
      );
    }
  }

  function reset() {
    setLoaded(null);
    setReport(null);
    setError(null);
    setStep("file");
    setDuplicates("skip");
  }

  if (step === "done" && report)
    return (
      <section aria-labelledby="import-title" className="settings-form">
        <h2 id="import-title">Import finished</h2>
        <p role="status">
          Added {report.created} {kindLabel[kind]}
          {report.companiesCreated
            ? ` and ${report.companiesCreated} new companies`
            : ""}
          .
          {report.duplicate + report.invalid > 0
            ? ` ${report.duplicate + report.invalid} rows were left out.`
            : ""}
        </p>
        <div className="settings-actions">
          {loaded && report.duplicate + report.invalid > 0 && (
            <Button
              onClick={() =>
                download(
                  "rows-not-imported.csv",
                  buildProblemReport(
                    loaded.csv.header,
                    loaded.csv.rows,
                    report,
                  ),
                )
              }
            >
              Download the rows left out
            </Button>
          )}
          <a className="button-link" href={`#${kind}?workspace=${workspaceId}`}>
            View {kindLabel[kind]}
          </a>
          <Button onClick={reset}>Import another file</Button>
        </div>
      </section>
    );

  if (step === "file")
    return (
      <section aria-labelledby="import-title" className="settings-form">
        <h2 id="import-title">Import from a spreadsheet</h2>
        <p className="field-hint">
          Export your sheet as CSV from Excel, Google Sheets or your old CRM.
          The first row must be the column names. Nothing is saved until you
          confirm.
        </p>
        <fieldset className="template-choice">
          <legend>What are you importing?</legend>
          {(["contacts", "companies"] as const).map((option) => (
            <label key={option}>
              <input
                type="radio"
                name="import-kind"
                checked={kind === option}
                onChange={() => {
                  setKind(option);
                  if (loaded) setMapping(autoMap(option, loaded.csv.header));
                }}
              />
              <span>
                <strong>
                  {option === "contacts" ? "People (contacts)" : "Companies"}
                </strong>
                <small>
                  {option === "contacts"
                    ? "Name, email, phone, job title and the company they work at."
                    : "Name, website, industry and notes."}
                </small>
              </span>
            </label>
          ))}
        </fieldset>
        <label>
          CSV file
          <input
            type="file"
            accept=".csv,text/csv,.txt"
            onChange={(event) => void chooseFile(event.target.files?.[0])}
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
          <Button
            variant="primary"
            disabled={!loaded}
            onClick={() => setStep("map")}
          >
            Continue
          </Button>
        </div>
      </section>
    );

  if (!loaded) return null;
  const missing = missingRequired(kind, mapping);

  if (step === "map")
    return (
      <section aria-labelledby="import-title" className="settings-form">
        <h2 id="import-title">Match your columns</h2>
        <p className="field-hint">
          We matched what we could. Choose which column holds each piece of
          information, or leave it out.
        </p>
        <div className="table-scroll">
          <table>
            <caption className="sr-only">Column mapping</caption>
            <thead>
              <tr>
                <th>CoreCRM field</th>
                <th>Your column</th>
                <th>First row says</th>
              </tr>
            </thead>
            <tbody>
              {fieldSpecs[kind].map((spec) => {
                const index = mapping[spec.key] ?? null;
                return (
                  <tr key={spec.key}>
                    <td>
                      {spec.label}
                      {spec.required ? " (required)" : ""}
                    </td>
                    <td>
                      <select
                        aria-label={`Column for ${spec.label}`}
                        value={index === null ? "" : String(index)}
                        onChange={(event) =>
                          setMapping({
                            ...mapping,
                            [spec.key]:
                              event.target.value === ""
                                ? null
                                : Number(event.target.value),
                          })
                        }
                      >
                        <option value="">Do not import</option>
                        {loaded.csv.header.map((title, position) => (
                          <option key={position} value={position}>
                            {title || `Column ${position + 1}`}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      {index === null
                        ? ""
                        : (loaded.csv.rows[0]?.[index] ?? "")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {missing.length > 0 && (
          <p role="alert" className="error">
            Choose a column for: {missing.map((spec) => spec.label).join(", ")}.
          </p>
        )}
        <div className="settings-actions">
          <Button onClick={() => setStep("file")}>Back</Button>
          <Button
            variant="primary"
            disabled={missing.length > 0}
            onClick={() => setStep("preview")}
          >
            Check the file
          </Button>
        </div>
      </section>
    );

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
            {(
              [
                [
                  "skip",
                  "Skip them",
                  "Recommended. Nothing is changed or doubled.",
                ],
                ["import", "Add them anyway", "You will have two of each."],
              ] as const
            ).map(([value, title, hint]) => (
              <label key={value}>
                <input
                  type="radio"
                  name="duplicates"
                  checked={duplicates === value}
                  onChange={() => {
                    setReport(null);
                    setDuplicates(value);
                  }}
                />
                <span>
                  <strong>{title}</strong>
                  <small>{hint}</small>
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
                  {held.slice(0, 50).map((row) => (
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
          {held.length > 50 && (
            <p className="field-hint">Showing the first 50 of {held.length}.</p>
          )}
        </>
      )}
      <div className="settings-actions">
        <Button onClick={() => setStep("map")}>Back</Button>
        {report && held.length > 0 && (
          <Button
            onClick={() =>
              download(
                "rows-not-imported.csv",
                buildProblemReport(loaded.csv.header, loaded.csv.rows, report),
              )
            }
          >
            Download problem rows
          </Button>
        )}
        <Button
          variant="primary"
          disabled={isPending || !report || report.create === 0}
          onClick={async () => {
            setError(null);
            const done = await submit(async () => {
              try {
                setReport(
                  await submitImport(workspaceId, kind, rows, {
                    dryRun: false,
                    duplicates,
                  }),
                );
                return true;
              } catch (failure) {
                setError(
                  failure instanceof Error
                    ? failure.message
                    : "The import failed. Nothing was added.",
                );
                return false;
              }
            });
            if (done) {
              onImported();
              setStep("done");
            }
          }}
        >
          {isPending
            ? "Importing…"
            : `Import ${report?.create ?? 0} ${kindLabel[kind]}`}
        </Button>
      </div>
    </section>
  );
}
