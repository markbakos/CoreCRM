import { Button } from "../../shared/ui/Button";
import { useState } from "react";
import { EditorDialog } from "../../shared/ui/EditorDialog";
import { FormField } from "../../shared/ui/FormField";
import type { Company, Contact } from "../relationships";
import { dealSchema, stages, type Deal } from "./model";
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
  const isDirty = JSON.stringify(deal) !== JSON.stringify(draft);
  const linkedContact = contacts.find((item) => item.id === draft.contactId);
  const contactMismatch =
    !!draft.companyId &&
    !!linkedContact?.companyId &&
    linkedContact.companyId !== draft.companyId;
  return (
    <EditorDialog
      title={deal.title || "New deal"}
      description="Keep the relationship moving forward."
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
        <FormField label="Linked company">
          <select
            aria-label="Linked company"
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
              .filter((item) => !item.archivedAt || item.id === draft.companyId)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {item.archivedAt ? " (archived)" : ""}
                </option>
              ))}
          </select>
        </FormField>
        <FormField label="Company">
          <input
            required
            maxLength={100}
            name="company"
            readOnly={!!draft.companyId}
            value={draft.company}
            onChange={(event) =>
              setDraft({ ...draft, company: event.target.value })
            }
          />
        </FormField>
        <FormField
          label="Linked contact"
          hint={
            contactMismatch
              ? "This contact belongs to a different company. Choose another contact, unlink it, or restore the company before saving."
              : undefined
          }
        >
          <select
            aria-label="Linked contact"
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
        <FormField label="Contact">
          <input
            maxLength={100}
            name="contact"
            readOnly={!!draft.contactId}
            value={draft.contact}
            onChange={(event) =>
              setDraft({ ...draft, contact: event.target.value })
            }
          />
        </FormField>
        <div className="form-pair">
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
                const stage = dealSchema.shape.stage.parse(event.target.value);
                setDraft({ ...draft, stage });
              }}
            >
              {stages.map((stage) => (
                <option key={stage}>{stage}</option>
              ))}
            </select>
          </FormField>
        </div>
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
        <FormField label="Notes">
          <textarea
            rows={4}
            maxLength={5000}
            name="notes"
            placeholder="Add useful context…"
            value={draft.notes}
            onChange={(event) =>
              setDraft({ ...draft, notes: event.target.value })
            }
          />
        </FormField>
        {(validation || error) && (
          <p role="alert" className="error">
            {validation || error}
          </p>
        )}
        <footer className="editor-footer">
          <Button variant="primary" type="submit">
            Save deal
          </Button>
        </footer>
      </form>
    </EditorDialog>
  );
}
