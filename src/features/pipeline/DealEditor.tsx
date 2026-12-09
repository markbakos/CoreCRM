import { Button } from "../../shared/ui/Button";
import { useId, useState } from "react";
import {
  EditorContent,
  EditorDialog,
  EditorFooter,
} from "../../shared/ui/EditorDialog";
import { FormField, FormPair, FormSection } from "../../shared/ui/FormField";
import type { Company, Contact } from "../relationships";
import { dealSchema, stages, type Deal } from "./model";
import { Notice } from "../../shared/ui/Notice";
type Props = {
  deal: Deal;
  companies: readonly Company[];
  contacts: readonly Contact[];
  onSave: (deal: Deal) => boolean;
  onClose: () => void;
  error: string | null;
};
export function DealEditor({
  deal,
  companies,
  contacts,
  onSave,
  onClose,
  error,
}: Props) {
  const [draft, setDraft] = useState(deal);
  const [validation, setValidation] = useState("");
  const contactMismatchId = useId();
  const isDirty = JSON.stringify(deal) !== JSON.stringify(draft);
  const linkedContact = contacts.find((item) => item.id === draft.contactId);
  const contactMismatch =
    !!draft.companyId &&
    !!linkedContact?.companyId &&
    linkedContact.companyId !== draft.companyId;
  return (
    <EditorDialog
      title={deal.title || "New deal"}
      context={deal.title ? "Deal" : undefined}
      isDirty={isDirty}
      onClose={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const parsed = dealSchema.safeParse(draft);
          if (!parsed.success) {
            setValidation(
              parsed.error.issues[0]?.message ?? "Check your fields.",
            );
            return;
          }
          setValidation("");
          if (onSave(parsed.data)) onClose();
        }}
      >
        <EditorContent>
          <FormSection heading="Details">
            <FormField label="Deal name">
              <input
                required
                maxLength={120}
                name="title"
                value={draft.title}
                onChange={(event) =>
                  setDraft({ ...draft, title: event.target.value })
                }
              />
            </FormField>
            <FormPair>
              <FormField label="Deal value · USD">
                <input
                  type="number"
                  min="0"
                  max="100000000"
                  step="1"
                  required
                  name="amount"
                  value={draft.amount}
                  onChange={(event) =>
                    setDraft({ ...draft, amount: event.target.valueAsNumber })
                  }
                />
              </FormField>
              <FormField label="Stage">
                <select
                  value={draft.stage}
                  onChange={(event) => {
                    const stage = dealSchema.shape.stage.parse(
                      event.target.value,
                    );
                    setDraft({ ...draft, stage });
                  }}
                >
                  {stages.map((stage) => (
                    <option key={stage}>{stage}</option>
                  ))}
                </select>
              </FormField>
            </FormPair>
            <FormField label="Deal owner">
              <select
                value={draft.owner}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    owner: dealSchema.shape.owner.parse(event.target.value),
                  })
                }
              >
                <option>Alex Morgan</option>
                <option>Jamie Chen</option>
              </select>
            </FormField>
            <FormField label="Next action">
              <input
                maxLength={160}
                name="nextAction"
                placeholder="e.g. Follow up on proposal…"
                value={draft.nextAction}
                onChange={(event) =>
                  setDraft({ ...draft, nextAction: event.target.value })
                }
              />
            </FormField>
          </FormSection>
          <FormSection heading="Relationships">
            <FormField label="Linked company">
              <select
                value={draft.companyId ?? ""}
                onChange={(event) => {
                  const company = companies.find(
                    (item) => item.id === event.target.value,
                  );
                  setDraft({
                    ...draft,
                    companyId: company?.id ?? null,
                    company: company?.name ?? draft.company,
                  });
                }}
              >
                <option value="">Unlinked company name</option>
                {companies
                  .filter(
                    (item) => !item.archivedAt || item.id === draft.companyId,
                  )
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                      {item.archivedAt ? " (archived)" : ""}
                    </option>
                  ))}
              </select>
            </FormField>
            {!draft.companyId && (
              <FormField label="Company">
                <input
                  required
                  maxLength={100}
                  name="company"
                  value={draft.company}
                  onChange={(event) =>
                    setDraft({ ...draft, company: event.target.value })
                  }
                />
              </FormField>
            )}
            <FormField label="Linked contact">
              <select
                aria-invalid={contactMismatch || undefined}
                aria-describedby={
                  contactMismatch ? contactMismatchId : undefined
                }
                value={draft.contactId ?? ""}
                onChange={(event) => {
                  const contact = contacts.find(
                    (item) => item.id === event.target.value,
                  );
                  const company = companies.find(
                    (item) => item.id === contact?.companyId,
                  );
                  setDraft({
                    ...draft,
                    contactId: contact?.id ?? null,
                    contact: contact?.name ?? draft.contact,
                    companyId: company?.id ?? draft.companyId,
                    company: company?.name ?? draft.company,
                  });
                }}
              >
                <option value="">Unlinked contact name</option>
                {contacts
                  .filter(
                    (item) =>
                      (!item.archivedAt || item.id === draft.contactId) &&
                      (item.id === draft.contactId ||
                        !draft.companyId ||
                        !item.companyId ||
                        item.companyId === draft.companyId),
                  )
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                      {item.archivedAt ? " (archived)" : ""}
                    </option>
                  ))}
              </select>
            </FormField>
            {contactMismatch && (
              <Notice variant="warning" id={contactMismatchId}>
                This contact belongs to a different company. Choose a matching
                company or contact, or unlink the contact.
              </Notice>
            )}
            {!draft.contactId && (
              <FormField label="Contact">
                <input
                  maxLength={100}
                  name="contact"
                  value={draft.contact}
                  onChange={(event) =>
                    setDraft({ ...draft, contact: event.target.value })
                  }
                />
              </FormField>
            )}
          </FormSection>
          <FormSection heading="Notes">
            <textarea
              rows={4}
              maxLength={5000}
              name="notes"
              aria-label="Notes"
              value={draft.notes}
              onChange={(event) =>
                setDraft({ ...draft, notes: event.target.value })
              }
            />
          </FormSection>
        </EditorContent>
        <EditorFooter error={validation || error}>
          <Button variant="primary" type="submit">
            Save deal
          </Button>
        </EditorFooter>
      </form>
    </EditorDialog>
  );
}
