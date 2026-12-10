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
import { Hint } from "../../shared/ui/Notice";
import { DuplicateNotice } from "../duplicates";
import { activeValues } from "../fields";
import { MethodsField } from "./MethodsField";
import { RecordExtras, type EditorLookups } from "./RecordExtras";
type CompanyFieldProps = {
  value: string | null;
  onChange: (value: string | null) => void;
  disabled: boolean;
};
type ContactEditorProps = {
  workspaceId: string;
  lookups: EditorLookups;
  contact: Contact;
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
  workspaceId,
  lookups,
  contact,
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
                  const parsed = contactSchema.safeParse({
                    ...draft,
                    methods: draft.methods.filter((method) =>
                      method.value.trim(),
                    ),
                    custom: activeValues(
                      lookups.fields,
                      draft.custom,
                      contact.custom,
                    ),
                  });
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
                    <DuplicateNotice
                      workspaceId={workspaceId}
                      probe={{
                        entity: "contact",
                        name: draft.name.trim(),
                        email: draft.email.trim(),
                        phone: draft.phone.trim(),
                        companyId: draft.companyId,
                        excludeId: contact.id,
                      }}
                    />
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
                  <FormSection heading="More emails and phone numbers">
                    <MethodsField
                      value={draft.methods}
                      disabled={isPending}
                      onChange={(methods) => setDraft({ ...draft, methods })}
                    />
                  </FormSection>
                  <RecordExtras
                    workspaceId={workspaceId}
                    lookups={lookups}
                    custom={draft.custom}
                    tagIds={draft.tagIds}
                    disabled={isPending}
                    onCustomChange={(custom) => setDraft({ ...draft, custom })}
                    onTagIdsChange={(tagIds) => setDraft({ ...draft, tagIds })}
                  />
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
