import { useState, type ReactNode } from "react";
import { Button } from "../../shared/ui/Button";
import { EditorDialog } from "../../shared/ui/EditorDialog";
import { FormField } from "../../shared/ui/FormField";
import { contactSchema, type Contact, type Company } from "./model";
export type ContactEditorProps = {
  contact: Contact;
  contacts: readonly Contact[];
  companies: readonly Company[];
  relatedDeals: number;
  error: string | null;
  children?: ReactNode;
  onSave: (contact: Contact) => boolean;
  onClose: () => void;
};
export function ContactEditor({
  contact,
  contacts,
  companies,
  relatedDeals,
  error,
  onSave,
  onClose,
  children,
}: ContactEditorProps) {
  const [draft, setDraft] = useState(contact);
  const [validation, setValidation] = useState("");
  const isDirty = JSON.stringify(draft) !== JSON.stringify(contact);
  const duplicate =
    draft.email &&
    contacts.some(
      (item) =>
        item.id !== draft.id &&
        item.email.toLocaleLowerCase() ===
          draft.email.trim().toLocaleLowerCase(),
    );
  return (
    <EditorDialog
      title={contact.name || "New contact"}
      description="Make your next conversation a little more personal."
      isDirty={isDirty}
      onClose={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const parsed = contactSchema.safeParse(draft);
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
        <FormField label="Contact name">
          <input
            name="name"
            required
            maxLength={100}
            autoComplete="name"
            value={draft.name}
            onChange={(event) =>
              setDraft({ ...draft, name: event.target.value })
            }
          />
        </FormField>
        <FormField label="Email">
          <input
            type="email"
            name="email"
            autoComplete="email"
            value={draft.email}
            onChange={(event) =>
              setDraft({ ...draft, email: event.target.value })
            }
          />
        </FormField>
        {duplicate && (
          <p className="record-notice" role="status">
            Another contact uses this email. Check for duplicates before saving;
            records will stay separate.
          </p>
        )}
        <FormField label="Phone">
          <input
            type="tel"
            name="phone"
            autoComplete="tel"
            maxLength={50}
            value={draft.phone}
            onChange={(event) =>
              setDraft({ ...draft, phone: event.target.value })
            }
          />
        </FormField>
        <FormField label="Job title">
          <input
            name="jobTitle"
            autoComplete="organization-title"
            maxLength={100}
            value={draft.jobTitle}
            onChange={(event) =>
              setDraft({ ...draft, jobTitle: event.target.value })
            }
          />
        </FormField>
        <FormField label="Company">
          <select
            aria-label="Contact company"
            value={draft.companyId ?? ""}
            onChange={(event) =>
              setDraft({ ...draft, companyId: event.target.value || null })
            }
          >
            <option value="">No company</option>
            {companies
              .filter((item) => !item.archivedAt || item.id === draft.companyId)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {item.archivedAt ? " (archived)" : ""}
                </option>
              ))}
          </select>
        </FormField>
        <FormField label="Contact notes">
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
            {relatedDeals} linked deals. Changing company must remain consistent
            with linked deals.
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
          {draft.archivedAt ? "Restore contact" : "Archive contact"}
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
            Save contact
          </Button>
        </footer>
      </form>
    </EditorDialog>
  );
}
