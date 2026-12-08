import { useState, type ReactNode } from "react";
import { Button } from "../../shared/ui/Button";
import { EditorDialog } from "../../shared/ui/EditorDialog";
import { FormField } from "../../shared/ui/FormField";
import { companySchema, type Company } from "./model";
export type CompanyEditorProps = {
  company: Company;
  companies: readonly Company[];
  relatedContacts: number;
  relatedDeals: number;
  error: string | null;
  children?: ReactNode;
  onSave: (company: Company) => boolean;
  onClose: () => void;
};
export function CompanyEditor({
  company,
  companies,
  relatedContacts,
  relatedDeals,
  error,
  onSave,
  onClose,
  children,
}: CompanyEditorProps) {
  const [draft, setDraft] = useState(company);
  const [validation, setValidation] = useState("");
  const isDirty = JSON.stringify(draft) !== JSON.stringify(company);
  const duplicate =
    draft.domain &&
    companies.some(
      (item) =>
        item.id !== draft.id &&
        item.domain.toLocaleLowerCase() ===
          draft.domain.trim().toLocaleLowerCase(),
    );
  return (
    <EditorDialog
      title={company.name || "New company"}
      description="Keep company context connected to your relationships."
      isDirty={isDirty}
      onClose={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const parsed = companySchema.safeParse(draft);
          if (!parsed.success) {
            setValidation(
              parsed.error.issues[0]?.message ?? "Check the fields.",
            );
            return;
          }
          setValidation("");
          if (onSave(parsed.data)) onClose();
        }}
      >
        <FormField label="Company name">
          <input
            name="name"
            required
            maxLength={100}
            value={draft.name}
            onChange={(event) =>
              setDraft({ ...draft, name: event.target.value })
            }
          />
        </FormField>
        <FormField
          label="Domain"
          hint="Optional. Enter example.com without https://."
        >
          <input
            name="domain"
            maxLength={253}
            value={draft.domain}
            onChange={(event) =>
              setDraft({ ...draft, domain: event.target.value })
            }
          />
        </FormField>
        {duplicate && (
          <p className="record-notice" role="status">
            Another company uses this domain. Check for duplicates before
            saving; records will stay separate.
          </p>
        )}
        <FormField label="Industry">
          <input
            name="industry"
            maxLength={100}
            value={draft.industry}
            onChange={(event) =>
              setDraft({ ...draft, industry: event.target.value })
            }
          />
        </FormField>
        <FormField label="Company notes">
          <textarea
            name="notes"
            rows={4}
            maxLength={5000}
            value={draft.notes}
            onChange={(event) =>
              setDraft({ ...draft, notes: event.target.value })
            }
          />
        </FormField>
        <section className="record-related">
          <h3>Relationships</h3>
          <p>
            {relatedContacts} linked contacts · {relatedDeals} linked deals
          </p>
          <p>
            Archiving hides this company from active lists and preserves
            existing links.
          </p>
        </section>
        {!isDirty && children}
        <Button
          onClick={() =>
            setDraft({
              ...draft,
              archivedAt: draft.archivedAt ? null : new Date().toISOString(),
            })
          }
        >
          {draft.archivedAt ? "Restore company" : "Archive company"}
        </Button>
        <p className="field-hint">
          Status: {draft.archivedAt ? "Archived" : "Active"} · Save to apply
          changes.
        </p>
        {(validation || error) && (
          <p role="alert" className="error">
            {validation || error}
          </p>
        )}
        <footer className="editor-footer">
          <Button variant="primary" type="submit">
            Save company
          </Button>
        </footer>
      </form>
    </EditorDialog>
  );
}
