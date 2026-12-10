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
import { companySchema, type Company } from "./model";
import { Hint } from "../../shared/ui/Notice";
import { DuplicateNotice } from "../duplicates";
import { activeValues } from "../fields";
import { RecordExtras, type EditorLookups } from "./RecordExtras";
type CompanyEditorProps = {
  workspaceId: string;
  lookups: EditorLookups;
  company: Company;
  relatedContacts: number;
  relatedDeals: number;
  error: string | null;
  children?: ReactNode;
  footerActions?: ReactNode;
  /** Tasks and timeline of an existing record, shown beside the details. */
  activity?: ReactNode;
  onSave: (company: Company) => boolean | Promise<boolean>;
  onClose: () => void;
};
export function CompanyEditor({
  workspaceId,
  lookups,
  company,
  relatedContacts,
  relatedDeals,
  error,
  onSave,
  onClose,
  children,
  footerActions,
  activity,
}: CompanyEditorProps) {
  const [draft, setDraft] = useState(company);
  const [validation, setValidation] = useState("");
  const { isPending, submitError, submit } = useAsyncSubmit();
  const domainHintId = useId();
  const isDirty = JSON.stringify(draft) !== JSON.stringify(company);
  const isArchiveChangePending = draft.archivedAt !== company.archivedAt;
  return (
    <EditorDialog
      title={company.name || "New company"}
      context={company.name ? "Company" : undefined}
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
                  const parsed = companySchema.safeParse({
                    ...draft,
                    custom: activeValues(
                      lookups.fields,
                      draft.custom,
                      company.custom,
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
                    <FormField label="Company name">
                      <input
                        disabled={isPending}
                        name="name"
                        required
                        maxLength={100}
                        value={draft.name}
                        onChange={(event) =>
                          setDraft({ ...draft, name: event.target.value })
                        }
                      />
                    </FormField>
                    <FormPair>
                      <FormField
                        label="Domain"
                        hint="Enter a domain without https://."
                        hintId={domainHintId}
                      >
                        <input
                          disabled={isPending}
                          name="domain"
                          aria-label="Domain"
                          aria-describedby={domainHintId}
                          maxLength={253}
                          value={draft.domain}
                          onChange={(event) =>
                            setDraft({ ...draft, domain: event.target.value })
                          }
                        />
                      </FormField>
                      <FormField label="Industry">
                        <input
                          disabled={isPending}
                          name="industry"
                          maxLength={100}
                          value={draft.industry}
                          onChange={(event) =>
                            setDraft({ ...draft, industry: event.target.value })
                          }
                        />
                      </FormField>
                    </FormPair>
                    <DuplicateNotice
                      workspaceId={workspaceId}
                      probe={{
                        entity: "company",
                        name: draft.name.trim(),
                        domain: draft.domain.trim(),
                        excludeId: company.id,
                      }}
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
                    <Hint>
                      {relatedContacts} linked{" "}
                      {relatedContacts === 1 ? "contact" : "contacts"}
                      {" · "}
                      {relatedDeals} linked{" "}
                      {relatedDeals === 1 ? "deal" : "deals"}
                    </Hint>
                  </FormSection>
                  <FormSection heading="Notes">
                    <textarea
                      disabled={isPending}
                      name="notes"
                      aria-label="Company notes"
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
                      {company.archivedAt ? "Archived" : "Active"}
                      {isArchiveChangePending && (
                        <>
                          {" · "}
                          {draft.archivedAt
                            ? "Save company to archive it. Existing links are preserved."
                            : "Save company to restore it."}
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
                            : (company.archivedAt ?? new Date().toISOString()),
                        })
                      }
                    >
                      {isArchiveChangePending
                        ? "Undo status change"
                        : company.archivedAt
                          ? "Restore company"
                          : "Archive company"}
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
                    {isPending ? "Saving…" : "Save company"}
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
