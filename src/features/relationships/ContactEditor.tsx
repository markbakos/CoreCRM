import { useId, useState, type ReactNode } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { Button } from "../../shared/ui/Button";
import {
  EditorContent,
  EditorDialog,
  EditorFooter,
} from "../../shared/ui/EditorDialog";
import { EditorTabs } from "../../shared/ui/EditorTabs";
import { FormField, FormPair, FormSection } from "../../shared/ui/FormField";
import { contactSchema, type Contact, type Company } from "./model";
import { Hint, Notice } from "../../shared/ui/Notice";
type CompanyFieldProps = {
  value: string | null;
  onChange: (value: string | null) => void;
  disabled: boolean;
};
type ContactEditorProps = {
  contact: Contact;
  contacts: readonly Contact[];
  companies: readonly Company[];
  relatedDeals: number;
  error: string | null;
  children?: ReactNode;
  footerActions?: ReactNode;
  /** Tasks and timeline of an existing record, shown beside the details. */
  activity?: ReactNode;
  renderCompanyField?: (props: CompanyFieldProps) => ReactNode;
  onSave: (contact: Contact) => boolean | Promise<boolean>;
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
  footerActions,
  activity,
  renderCompanyField,
}: ContactEditorProps) {
  const [draft, setDraft] = useState(contact);
  const [validation, setValidation] = useState("");
  const { isPending, submitError, submit } = useAsyncSubmit();
  const companyHintId = useId();
  const isDirty = JSON.stringify(draft) !== JSON.stringify(contact);
  const isArchiveChangePending = draft.archivedAt !== contact.archivedAt;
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
      context={contact.name ? "Contact" : undefined}
      isDirty={isDirty}
      isBusy={isPending}
      onClose={onClose}
    >
      <EditorTabs
        label="Record sections"
        tabs={[
          {
            id: "details",
            label: "Details",
            content: (
              <form
                onSubmit={async (event) => {
                  event.preventDefault();
                  const parsed = contactSchema.safeParse(draft);
                  if (!parsed.success) {
                    setValidation(
                      parsed.error.issues[0]?.message ?? "Check the fields.",
                    );
                    return;
                  }
                  if (await submit(() => onSave(parsed.data))) onClose();
                }}
              >
                <EditorContent>
                  <FormSection heading="Details">
                    <FormField label="Contact name">
                      <input
                        disabled={isPending}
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
                        disabled={isPending}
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
                      <Notice variant="warning">
                        Another contact uses this email. Check for a duplicate
                        before saving.
                      </Notice>
                    )}
                    <FormPair>
                      <FormField label="Phone">
                        <input
                          disabled={isPending}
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
                          disabled={isPending}
                          name="jobTitle"
                          autoComplete="organization-title"
                          maxLength={100}
                          value={draft.jobTitle}
                          onChange={(event) =>
                            setDraft({ ...draft, jobTitle: event.target.value })
                          }
                        />
                      </FormField>
                    </FormPair>
                  </FormSection>
                  <FormSection heading="Relationships">
                    {renderCompanyField ? (
                      renderCompanyField({
                        value: draft.companyId,
                        onChange: (companyId) =>
                          setDraft({ ...draft, companyId }),
                        disabled: isPending,
                      })
                    ) : (
                      <FormField label="Company">
                        <select
                          disabled={isPending}
                          aria-label="Contact company"
                          aria-describedby={
                            relatedDeals > 0 ? companyHintId : undefined
                          }
                          value={draft.companyId ?? ""}
                          onChange={(event) =>
                            setDraft({
                              ...draft,
                              companyId: event.target.value || null,
                            })
                          }
                        >
                          <option value="">No company</option>
                          {companies
                            .filter(
                              (item) =>
                                !item.archivedAt || item.id === draft.companyId,
                            )
                            .map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name}
                                {item.archivedAt ? " (archived)" : ""}
                              </option>
                            ))}
                        </select>
                      </FormField>
                    )}
                    {relatedDeals > 0 && (
                      <Hint id={companyHintId}>
                        A selected company must match the company on any linked
                        deal.
                      </Hint>
                    )}
                  </FormSection>
                  <FormSection heading="Notes">
                    <textarea
                      disabled={isPending}
                      name="notes"
                      aria-label="Contact notes"
                      rows={4}
                      maxLength={5000}
                      value={draft.notes}
                      onChange={(event) =>
                        setDraft({ ...draft, notes: event.target.value })
                      }
                    />
                  </FormSection>
                  {!isDirty && children}
                  <FormSection heading="Status">
                    <Hint role="status">
                      {contact.archivedAt ? "Archived" : "Active"}
                      {isArchiveChangePending && (
                        <>
                          {" · "}
                          {draft.archivedAt
                            ? "Save contact to archive it. Existing links are preserved."
                            : "Save contact to restore it."}
                        </>
                      )}
                    </Hint>
                    <Button
                      disabled={isPending}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          archivedAt: draft.archivedAt
                            ? null
                            : (contact.archivedAt ?? new Date().toISOString()),
                        })
                      }
                    >
                      {isArchiveChangePending
                        ? "Undo status change"
                        : contact.archivedAt
                          ? "Restore contact"
                          : "Archive contact"}
                    </Button>
                  </FormSection>
                </EditorContent>
                <EditorFooter
                  error={[validation, error, submitError]
                    .filter(Boolean)
                    .join(" ")}
                >
                  {footerActions}
                  <Button variant="primary" type="submit" disabled={isPending}>
                    {isPending ? "Saving…" : "Save contact"}
                  </Button>
                </EditorFooter>
              </form>
            ),
          },
          ...(activity
            ? [{ id: "activity", label: "Activity", content: activity }]
            : []),
        ]}
      />
    </EditorDialog>
  );
}
