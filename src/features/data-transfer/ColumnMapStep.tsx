import type { ParsedCsv } from "../../shared/lib/csv";
import { Button } from "../../shared/ui/Button";
import { fieldSpecs, missingRequired, type ImportKind } from "./mapping";

type ColumnMapStepProps = {
  kind: ImportKind;
  csv: ParsedCsv;
  mapping: Record<string, number | null>;
  onMappingChange: (mapping: Record<string, number | null>) => void;
  onBack: () => void;
  onContinue: () => void;
};

export function ColumnMapStep({
  kind,
  csv,
  mapping,
  onMappingChange,
  onBack,
  onContinue,
}: ColumnMapStepProps) {
  const missing = missingRequired(kind, mapping);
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
                        onMappingChange({
                          ...mapping,
                          [spec.key]:
                            event.target.value === ""
                              ? null
                              : Number(event.target.value),
                        })
                      }
                    >
                      <option value="">Do not import</option>
                      {csv.header.map((title, position) => (
                        <option key={position} value={position}>
                          {title || `Column ${position + 1}`}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>{index === null ? "" : (csv.rows[0]?.[index] ?? "")}</td>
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
        <Button onClick={onBack}>Back</Button>
        <Button
          variant="primary"
          disabled={missing.length > 0}
          onClick={onContinue}
        >
          Check the file
        </Button>
      </div>
    </section>
  );
}
