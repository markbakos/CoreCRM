import type { ParsedCsv } from "../../shared/lib/csv";
import { Button } from "../../shared/ui/Button";
import { missingRequired, type FieldSpec, type ImportKind } from "./mapping";
import { Hint, Notice } from "../../shared/ui/Notice";
import { Actions, Stack } from "../../shared/ui/Stack";
import { TableScroll } from "../../shared/ui/TableScroll";
import { VisuallyHidden } from "../../shared/ui/VisuallyHidden";

type ColumnMapStepProps = {
  kind: ImportKind;
  /** Everything that can be matched: built-in fields and the workspace's custom fields. */
  specs: readonly FieldSpec[];
  csv: ParsedCsv;
  mapping: Record<string, number | null>;
  onMappingChange: (mapping: Record<string, number | null>) => void;
  onBack: () => void;
  onContinue: () => void;
};

export function ColumnMapStep({
  kind,
  specs,
  csv,
  mapping,
  onMappingChange,
  onBack,
  onContinue,
}: ColumnMapStepProps) {
  const missing = missingRequired(kind, mapping);
  return (
    <Stack as="section" aria-labelledby="import-title">
      <h2 id="import-title">Match your columns</h2>
      <Hint>
        We matched what we could. Choose which column holds each piece of
        information, or leave it out.
      </Hint>
      <TableScroll>
        <table>
          <caption>
            <VisuallyHidden>Column mapping</VisuallyHidden>
          </caption>
          <thead>
            <tr>
              <th>CoreCRM field</th>
              <th>Your column</th>
              <th>First row says</th>
            </tr>
          </thead>
          <tbody>
            {specs.map((spec) => {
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
      </TableScroll>
      {missing.length > 0 && (
        <Notice variant="error">
          Choose a column for: {missing.map((spec) => spec.label).join(", ")}.
        </Notice>
      )}
      <Actions>
        <Button onClick={onBack}>Back</Button>
        <Button
          variant="primary"
          disabled={missing.length > 0}
          onClick={onContinue}
        >
          Check the file
        </Button>
      </Actions>
    </Stack>
  );
}
