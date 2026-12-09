import { useState, type ReactNode } from "react";
import { useAsyncSubmit } from "../../shared/hooks/useAsyncSubmit";
import { Button } from "../../shared/ui/Button";
import {
  EditorContent,
  EditorDialog,
  EditorFooter,
} from "../../shared/ui/EditorDialog";
import { FormField, FormPair, FormSection } from "../../shared/ui/FormField";
import { CompanyPicker } from "../relationships/CompanyPicker";
import { ContactPicker } from "../relationships/ContactPicker";
import type { DealFields } from "./api";
import { CurrencySelect } from "../../shared/ui/CurrencySelect";
import {
  amountToText,
  parseAmount,
  type Deal,
  type Member,
  type Stage,
} from "./model";

type Draft = {
  title: string;
  companyId: string | null;
  companyName: string | null;
  contactId: string | null;
  contactName: string | null;
  // undefined: not known yet; null: the contact has no company.
  contactCompanyId: string | null | undefined;
  ownerId: string;
  amountText: string;
  currency: string;
  stageId: string;
  nextAction: string;
  notes: string;
  archived: boolean;
};

export type DealEditorProps = {
  workspaceId: string;
  deal: Deal | null;
  initial: { stageId: string; currency: string; ownerId: string };
  stages: readonly Stage[];
  members: readonly Member[];
  error: string | null;
  footerActions?: ReactNode;
  onSave: (
    fields: DealFields & { stageId: string; archived: boolean },
  ) => Promise<boolean>;
  onClose: () => void;
};

function toDraft(
  deal: Deal | null,
  initial: DealEditorProps["initial"],
): Draft {
  return {
    title: deal?.title ?? "",
    companyId: deal?.companyId ?? null,
    companyName: deal?.companyName ?? null,
    contactId: deal?.contactId ?? null,
    contactName: deal?.contactName ?? null,
    contactCompanyId: deal?.contactId ? undefined : null,
    ownerId: deal ? (deal.ownerId ?? "") : initial.ownerId,
    amountText: deal ? amountToText(deal.amountMinor, deal.currency) : "",
    currency: deal?.currency ?? initial.currency,
    stageId: deal?.stageId ?? initial.stageId,
    nextAction: deal?.nextAction ?? "",
    notes: deal?.notes ?? "",
    archived: !!deal?.archivedAt,
  };
}

export function DealEditor({
  workspaceId,
  deal,
  initial,
  stages,
  members,
  error,
  footerActions,
  onSave,
  onClose,
}: DealEditorProps) {
  const [original] = useState(() => toDraft(deal, initial));
  const [draft, setDraft] = useState(original);
  const [validation, setValidation] = useState("");
  const [linkNotice, setLinkNotice] = useState("");
  const { isPending, submit } = useAsyncSubmit();
  const isDirty = JSON.stringify(draft) !== JSON.stringify(original);
  const stageName = stages.find((item) => item.id === draft.stageId)?.name;
  return (
    <EditorDialog
      title={deal?.title || "New deal"}
      context={deal ? `Deal · ${stageName ?? ""}` : undefined}
      isDirty={isDirty}
      isBusy={isPending}
      onClose={onClose}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const title = draft.title.trim();
          if (!title) return setValidation("Enter a deal name.");
          const amount = parseAmount(draft.amountText, draft.currency);
          if (!amount.ok) return setValidation(amount.error);
          setValidation("");
          const saved = await submit(() =>
            onSave({
              title,
              companyId: draft.companyId,
              contactId: draft.contactId,
              ownerId: draft.ownerId || null,
              amountMinor: amount.amountMinor,
              currency: draft.currency,
              nextAction: draft.nextAction.trim(),
              notes: draft.notes,
              stageId: draft.stageId,
              archived: draft.archived,
            }),
          );
          if (saved) onClose();
        }}
      >
        <EditorContent>
          <FormSection heading="Details">
            <FormField label="Deal name">
              <input
                required
                disabled={isPending}
                maxLength={120}
                name="title"
                value={draft.title}
                onChange={(event) =>
                  setDraft({ ...draft, title: event.target.value })
                }
              />
            </FormField>
            <FormPair>
              <FormField label="Deal value">
                <input
                  disabled={isPending}
                  inputMode="decimal"
                  name="amount"
                  autoComplete="off"
                  placeholder="0.00"
                  value={draft.amountText}
                  onChange={(event) =>
                    setDraft({ ...draft, amountText: event.target.value })
                  }
                />
              </FormField>
              <FormField label="Currency">
                <CurrencySelect
                  disabled={isPending}
                  name="currency"
                  value={draft.currency}
                  onValueChange={(currency) => setDraft({ ...draft, currency })}
                />
              </FormField>
            </FormPair>
            {!deal && (
              <FormField label="Stage">
                <select
                  disabled={isPending}
                  name="stage"
                  value={draft.stageId}
                  onChange={(event) =>
                    setDraft({ ...draft, stageId: event.target.value })
                  }
                >
                  {stages.map((stage) => (
                    <option key={stage.id} value={stage.id}>
                      {stage.name}
                    </option>
                  ))}
                </select>
              </FormField>
            )}
            <FormField label="Deal owner">
              <select
                disabled={isPending}
                name="owner"
                value={draft.ownerId}
                onChange={(event) =>
                  setDraft({ ...draft, ownerId: event.target.value })
                }
              >
                <option value="">Unassigned</option>
                {members.map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Next action">
              <input
                disabled={isPending}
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
            <CompanyPicker
              workspaceId={workspaceId}
              value={draft.companyId}
              knownName={draft.companyName}
              disabled={isPending}
              onChange={(companyId, company) => {
                const contactStays =
                  !draft.contactId ||
                  !companyId ||
                  draft.contactCompanyId === null ||
                  draft.contactCompanyId === companyId;
                setLinkNotice(
                  contactStays
                    ? ""
                    : "The linked contact belongs to a different company, so it was unlinked.",
                );
                setDraft({
                  ...draft,
                  companyId,
                  companyName: company?.name ?? null,
                  ...(contactStays
                    ? {}
                    : {
                        contactId: null,
                        contactName: null,
                        contactCompanyId: null,
                      }),
                });
              }}
            />
            <ContactPicker
              workspaceId={workspaceId}
              value={draft.contactId}
              knownName={draft.contactName}
              disabled={isPending}
              onChange={(contactId, contact) => {
                setLinkNotice("");
                setDraft({
                  ...draft,
                  contactId,
                  contactName: contact?.name ?? null,
                  contactCompanyId: contact ? contact.companyId : null,
                  ...(contact?.companyId
                    ? {
                        companyId: contact.companyId,
                        companyName: contact.companyName,
                      }
                    : {}),
                });
              }}
            />
            {linkNotice && (
              <p className="record-notice" role="status">
                {linkNotice}
              </p>
            )}
          </FormSection>
          <FormSection heading="Notes">
            <textarea
              disabled={isPending}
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
          {deal && (
            <FormSection heading="Status">
              <p className="field-hint" role="status">
                {deal.archivedAt ? "Archived" : "Active"}
                {draft.archived !== !!deal.archivedAt &&
                  (draft.archived
                    ? " · Save deal to archive it."
                    : " · Save deal to restore it.")}
              </p>
              <Button
                disabled={isPending}
                onClick={() =>
                  setDraft({ ...draft, archived: !draft.archived })
                }
              >
                {draft.archived !== !!deal.archivedAt
                  ? "Undo status change"
                  : deal.archivedAt
                    ? "Restore deal"
                    : "Archive deal"}
              </Button>
            </FormSection>
          )}
        </EditorContent>
        <EditorFooter error={[validation, error].filter(Boolean).join(" ")}>
          {footerActions}
          <Button variant="primary" type="submit" disabled={isPending}>
            {isPending ? "Saving…" : "Save deal"}
          </Button>
        </EditorFooter>
      </form>
    </EditorDialog>
  );
}
