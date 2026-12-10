import { useCallback, useEffect, useMemo, useState } from "react";
import { parseCsv } from "../../shared/lib/csv";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import {
  maxImportBytes,
  maxImportRows,
  submitImport,
  type DuplicateRule,
  type ImportMode,
  type ImportReport,
} from "./api";
import { useLoad } from "../../shared/hooks/useLoad";
import { getFields } from "../fields";
import { ColumnMapStep } from "./ColumnMapStep";
import { ImportDoneStep } from "./ImportDoneStep";
import { ImportFileStep, type LoadedFile } from "./ImportFileStep";
import { ImportPreviewStep } from "./ImportPreviewStep";
import {
  applyMapping,
  autoMap,
  customSpecs,
  fieldSpecs,
  type ImportKind,
} from "./mapping";

type ImportWizardProps = {
  workspaceId: string;
  // Called after rows were created so the rest of the app can refresh.
  onImported: () => void;
};

type Step = "file" | "map" | "preview" | "done";

/** Reads and validates a chosen file; returns the data or a message for the person. */
async function readCsvFile(
  file: File,
): Promise<{ loaded: LoadedFile } | { error: string }> {
  if (file.size > maxImportBytes)
    return {
      error: "That file is larger than 10 MB. Split it into smaller files.",
    };
  try {
    const csv = parseCsv(await file.text());
    if (csv.header.length === 0 || csv.rows.length === 0)
      return {
        error:
          "The file has no data rows. The first row must be the column names.",
      };
    if (csv.rows.length > maxImportRows)
      return {
        error: `The file has ${csv.rows.length} rows. Import up to ${maxImportRows} at a time.`,
      };
    return { loaded: { fileName: file.name, csv } };
  } catch (failure) {
    return {
      error:
        failure instanceof Error
          ? failure.message
          : "That file could not be read.",
    };
  }
}

export function ImportWizard({ workspaceId, onImported }: ImportWizardProps) {
  const [kind, setKind] = useState<ImportKind>("contacts");
  const [loaded, setLoaded] = useState<LoadedFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [mapping, setMapping] = useState<Record<string, number | null>>({});
  const [duplicates, setDuplicates] = useState<DuplicateRule>("skip");
  const [mode, setMode] = useState<ImportMode>("create");
  const [step, setStep] = useState<Step>("file");
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { isPending, submit } = useAsyncSubmit();

  // The workspace's custom fields become columns that can be matched.
  const loadFields = useCallback(
    (signal: AbortSignal) =>
      getFields(
        workspaceId,
        { entity: kind === "companies" ? "company" : "contact" },
        signal,
      ),
    [workspaceId, kind],
  );
  const { state: fieldState } = useLoad(loadFields);
  const extra = useMemo(
    () => (fieldState.status === "ready" ? customSpecs(fieldState.value) : []),
    [fieldState],
  );
  const specs = useMemo(() => [...fieldSpecs[kind], ...extra], [kind, extra]);

  const rows = useMemo(
    () => (loaded ? applyMapping(kind, loaded.csv.rows, mapping) : []),
    [kind, loaded, mapping],
  );

  // The preview is recomputed whenever the mapping or duplicate choice changes.
  useEffect(() => {
    if (step !== "preview") return;
    const controller = new AbortController();
    setError(null);
    setReport(null);
    submitImport(
      workspaceId,
      kind,
      rows,
      { dryRun: true, duplicates, mode },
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
  }, [step, workspaceId, kind, rows, duplicates, mode]);

  async function handleFileChosen(file: File | undefined) {
    setFileError(null);
    setLoaded(null);
    if (!file) return;
    const result = await readCsvFile(file);
    if ("error" in result) return setFileError(result.error);
    setLoaded(result.loaded);
    setMapping(autoMap(kind, result.loaded.csv.header, extra));
  }

  function handleKindChange(next: ImportKind) {
    setKind(next);
    if (loaded) setMapping(autoMap(next, loaded.csv.header, []));
  }

  function handleDuplicatesChange(rule: DuplicateRule) {
    setReport(null);
    setDuplicates(rule);
  }

  function handleRestart() {
    setLoaded(null);
    setReport(null);
    setError(null);
    setStep("file");
    setDuplicates("skip");
    setMode("create");
  }

  function handleModeChange(next: ImportMode) {
    setReport(null);
    setMode(next);
  }

  async function handleConfirm() {
    setError(null);
    const isDone = await submit(async () => {
      try {
        setReport(
          await submitImport(workspaceId, kind, rows, {
            dryRun: false,
            duplicates,
            mode,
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
    if (isDone) {
      onImported();
      setStep("done");
    }
  }

  if (step === "done" && report)
    return (
      <ImportDoneStep
        kind={kind}
        workspaceId={workspaceId}
        loaded={loaded}
        report={report}
        onRestart={handleRestart}
      />
    );
  if (step === "file" || !loaded)
    return (
      <ImportFileStep
        kind={kind}
        loaded={loaded}
        fileError={fileError}
        onKindChange={handleKindChange}
        onFileChosen={(file) => void handleFileChosen(file)}
        onContinue={() => {
          // Custom fields may have finished loading after the file was chosen.
          setMapping((current) => ({
            ...autoMap(kind, loaded?.csv.header ?? [], extra),
            ...current,
          }));
          setStep("map");
        }}
      />
    );
  if (step === "map")
    return (
      <ColumnMapStep
        kind={kind}
        specs={specs}
        csv={loaded.csv}
        mapping={mapping}
        onMappingChange={setMapping}
        onBack={() => setStep("file")}
        onContinue={() => setStep("preview")}
      />
    );
  return (
    <ImportPreviewStep
      kind={kind}
      loaded={loaded}
      rows={rows}
      report={report}
      error={error}
      duplicates={duplicates}
      mode={mode}
      isImporting={isPending}
      onDuplicatesChange={handleDuplicatesChange}
      onModeChange={handleModeChange}
      onBack={() => setStep("map")}
      onConfirm={() => void handleConfirm()}
    />
  );
}
