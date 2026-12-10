import { useCallback, useEffect, useState } from "react";
import { Building2, Users, Plus } from "lucide-react";
import { Avatar } from "../../shared/ui/Avatar";
import { Button } from "../../shared/ui/Button";
import { PageHeading } from "../../shared/ui/PageHeading";
import { SearchField } from "../../shared/ui/SearchField";
import { DataTable } from "../../shared/ui/DataTable";
import * as Collection from "../../shared/ui/Collection";
import { useCursorPage } from "../../shared/hooks/useCursorPage";
import { useDebouncedValue } from "../../shared/hooks/useDebouncedValue";
import { RequestError } from "../../shared/lib/apiRequest";
import { CompanyEditor } from "./CompanyEditor";
import { ContactEditor } from "./ContactEditor";
import { CompanyPicker } from "./CompanyPicker";
import {
  getCompanies,
  getCompany,
  getContact,
  getContacts,
  saveCompany,
  saveContact,
  type CompanyRecord,
  type ContactRecord,
  type RelationshipFilters,
} from "./api";
import type { Company, Contact } from "./model";
import { Notice, StatusMessage } from "../../shared/ui/Notice";
import { EmptyState, ErrorState } from "../../shared/ui/EmptyState";
import { CheckboxField, InlineField } from "../../shared/ui/ToolbarFields";
import { RecordActivity } from "../timeline";

type Resource = "companies" | "contacts";
type Editable =
  | { kind: "company"; record: Company; version?: number; contactCount: number }
  | { kind: "contact"; record: Contact; version?: number };
type RelationshipWorkspaceProps = {
  workspaceId: string;
  resource: Resource;
  filters: RelationshipFilters;
  onFiltersChange: (filters: RelationshipFilters) => void;
  onReauthenticate: () => void;
  currentUserId: string;
  canEditAnyNote: boolean;
  // A record to open as soon as the page has loaded, e.g. from search or a task.
  openId?: string | null;
  onOpenHandled?: () => void;
};
export function RelationshipWorkspace({
  workspaceId,
  resource,
  filters,
  onFiltersChange,
  onReauthenticate,
  currentUserId,
  canEditAnyNote,
  openId,
  onOpenHandled,
}: RelationshipWorkspaceProps) {
  const search = useDebouncedValue(filters.q);
  const load = useCallback(
    (after: string | null, signal: AbortSignal) =>
      resource === "companies"
        ? getCompanies(workspaceId, { ...filters, q: search }, after, signal)
        : getContacts(workspaceId, { ...filters, q: search }, after, signal),
    [workspaceId, resource, search, filters.sort, filters.archived],
  );
  const key = JSON.stringify([
    workspaceId,
    resource,
    search,
    filters.sort,
    filters.archived,
  ]);
  const page = useCursorPage<CompanyRecord | ContactRecord>(key, load);
  const [editing, setEditing] = useState<Editable | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSignInNeeded, setIsSignInNeeded] = useState(false);
  const [hasConflict, setHasConflict] = useState(false);
  const [notice, setNotice] = useState("");
  const title = resource === "companies" ? "Companies" : "Contacts";
  function open(record: CompanyRecord | ContactRecord) {
    setSaveError(null);
    setIsSignInNeeded(false);
    setHasConflict(false);
    setEditing(
      "domain" in record
        ? {
            kind: "company",
            record,
            version: record.version,
            contactCount: record.contactCount,
          }
        : { kind: "contact", record, version: record.version },
    );
  }
  function create() {
    setSaveError(null);
    setIsSignInNeeded(false);
    setHasConflict(false);
    const id = crypto.randomUUID();
    setEditing(
      resource === "companies"
        ? {
            kind: "company",
            record: {
              id,
              name: "",
              domain: "",
              industry: "",
              notes: "",
              archivedAt: null,
            },
            contactCount: 0,
          }
        : {
            kind: "contact",
            record: {
              id,
              name: "",
              email: "",
              phone: "",
              jobTitle: "",
              companyId: null,
              notes: "",
              archivedAt: null,
            },
          },
    );
  }
  useEffect(() => {
    if (!openId) return;
    let isCurrent = true;
    (resource === "companies"
      ? getCompany(workspaceId, openId)
      : getContact(workspaceId, openId)
    ).then(
      (record) => {
        if (!isCurrent) return;
        open(record);
        onOpenHandled?.();
      },
      () => {
        if (isCurrent) onOpenHandled?.();
      },
    );
    return () => {
      isCurrent = false;
    };
    // `open` only sets state, so it is not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId, resource, workspaceId]);
  async function loadLatest() {
    if (!editing?.version) return;
    if (!window.confirm("Replace your draft with the latest saved version?"))
      return;
    try {
      const latest =
        editing.kind === "company"
          ? await getCompany(workspaceId, editing.record.id)
          : await getContact(workspaceId, editing.record.id);
      setSaveError(null);
      setHasConflict(false);
      open(latest);
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "Could not load the latest version.",
      );
    }
  }
  async function handleSave(action: () => Promise<unknown>) {
    setSaveError(null);
    setIsSignInNeeded(false);
    setHasConflict(false);
    try {
      await action();
      setNotice("Record saved.");
      page.reset();
      return true;
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "Could not save. Try again.",
      );
      setIsSignInNeeded(error instanceof RequestError && error.status === 401);
      setHasConflict(error instanceof RequestError && error.status === 409);
      return false;
    }
  }
  const conflictActions = hasConflict && editing?.version && (
    <Button onClick={() => void loadLatest()}>Load latest version</Button>
  );
  const reauthentication = (
    <Button onClick={onReauthenticate}>Sign in again</Button>
  );
  const empty = (
    <EmptyState title={filters.q ? "No matching records" : "No records yet"}>
      {filters.q ? (
        <Button onClick={() => onFiltersChange({ ...filters, q: "" })}>
          Clear search
        </Button>
      ) : (
        <Button onClick={create}>
          New {resource === "companies" ? "company" : "contact"}
        </Button>
      )}
    </EmptyState>
  );
  return (
    <>
      <PageHeading
        title={title}
        count={page.data?.total}
        icon={
          resource === "companies" ? (
            <Building2 size={18} />
          ) : (
            <Users size={18} />
          )
        }
      >
        <Button variant="primary" onClick={create}>
          <Plus size={16} />
          New {resource === "companies" ? "company" : "contact"}
        </Button>
      </PageHeading>
      <Collection.Root aria-label={title} aria-busy={page.isLoading}>
        <Collection.Toolbar>
          <SearchField
            aria-label={`Search ${title.toLowerCase()}`}
            placeholder={`Search ${title.toLowerCase()}…`}
            maxLength={100}
            value={filters.q}
            onChange={(event) =>
              onFiltersChange({ ...filters, q: event.target.value })
            }
          />
          <InlineField label="Sort by name">
            <select
              aria-label="Sort by name"
              value={filters.sort}
              onChange={(event) =>
                onFiltersChange({
                  ...filters,
                  sort: event.target.value === "desc" ? "desc" : "asc",
                })
              }
            >
              <option value="asc">A–Z</option>
              <option value="desc">Z–A</option>
            </select>
          </InlineField>
          <CheckboxField
            label="Include archived"
            checked={filters.archived === "include"}
            onChange={(event) =>
              onFiltersChange({
                ...filters,
                archived: event.target.checked ? "include" : "exclude",
              })
            }
          />
          <Button onClick={page.refresh} disabled={page.isLoading}>
            Refresh
          </Button>
        </Collection.Toolbar>
        {notice && (
          <Notice variant="success" isPageLevel>
            {notice}
          </Notice>
        )}
        {page.isLoading ? (
          <StatusMessage>Loading {title.toLowerCase()}…</StatusMessage>
        ) : page.error ? (
          <ErrorState message={page.error.message} onRetry={page.refresh}>
            {page.error instanceof RequestError &&
              page.error.status === 401 &&
              reauthentication}
          </ErrorState>
        ) : (
          <DataTable
            items={page.data?.items ?? []}
            getId={(item) => item.id}
            caption={`${page.data?.total ?? 0} ${title.toLowerCase()} · ${filters.archived === "include" ? "active and archived" : "active only"}`}
            empty={empty}
            columns={[
              {
                id: "name",
                header: resource === "companies" ? "Company" : "Contact",
                render: (item) => (
                  <Button variant="text" onClick={() => open(item)}>
                    <Avatar
                      name={item.name}
                      variant={"domain" in item ? "organization" : "person"}
                      aria-hidden="true"
                    />
                    {item.name}
                  </Button>
                ),
              },
              ...(resource === "companies"
                ? [
                    {
                      id: "domain",
                      header: "Domain",
                      render: (item: CompanyRecord | ContactRecord) =>
                        "domain" in item ? item.domain || "—" : "—",
                    },
                    {
                      id: "industry",
                      header: "Industry",
                      render: (item: CompanyRecord | ContactRecord) =>
                        "industry" in item ? item.industry || "—" : "—",
                    },
                    {
                      id: "contacts",
                      header: "Contacts",
                      render: (item: CompanyRecord | ContactRecord) =>
                        "contactCount" in item ? item.contactCount : 0,
                    },
                  ]
                : [
                    {
                      id: "company",
                      header: "Company",
                      render: (item: CompanyRecord | ContactRecord) =>
                        "companyName" in item ? item.companyName || "—" : "—",
                    },
                    {
                      id: "email",
                      header: "Email",
                      render: (item: CompanyRecord | ContactRecord) =>
                        "email" in item ? item.email || "—" : "—",
                    },
                    {
                      id: "title",
                      header: "Job title",
                      render: (item: CompanyRecord | ContactRecord) =>
                        "jobTitle" in item ? item.jobTitle || "—" : "—",
                    },
                  ]),
              {
                id: "status",
                header: "Status",
                render: (item) => (item.archivedAt ? "Archived" : "Active"),
              },
            ]}
          />
        )}
        <Collection.Pagination
          canPrevious={page.canPrevious && !page.isLoading}
          canNext={!!page.data?.nextCursor && !page.isLoading}
          onPrevious={page.previous}
          onNext={page.next}
        >
          Page {page.page}
          {page.data ? ` · ${page.data.total} records` : ""}
        </Collection.Pagination>
      </Collection.Root>
      {editing?.kind === "company" && (
        <CompanyEditor
          key={`${editing.record.id}:${editing.version ?? 0}`}
          company={editing.record}
          companies={[]}
          relatedContacts={editing.contactCount}
          relatedDeals={0}
          error={saveError}
          activity={
            editing.version ? (
              <RecordActivity
                workspaceId={workspaceId}
                currentUserId={currentUserId}
                canEditAnyNote={canEditAnyNote}
                record={{ type: "company", id: editing.record.id }}
                recordName={editing.record.name}
              />
            ) : undefined
          }
          onSave={(company) =>
            handleSave(() => saveCompany(workspaceId, company, editing.version))
          }
          onClose={() => setEditing(null)}
          footerActions={
            isSignInNeeded ? reauthentication : conflictActions || undefined
          }
        />
      )}
      {editing?.kind === "contact" && (
        <ContactEditor
          key={`${editing.record.id}:${editing.version ?? 0}`}
          contact={editing.record}
          contacts={[]}
          companies={[]}
          relatedDeals={0}
          error={saveError}
          activity={
            editing.version ? (
              <RecordActivity
                workspaceId={workspaceId}
                currentUserId={currentUserId}
                canEditAnyNote={canEditAnyNote}
                record={{ type: "contact", id: editing.record.id }}
                recordName={editing.record.name}
              />
            ) : undefined
          }
          onSave={(contact) =>
            handleSave(() => saveContact(workspaceId, contact, editing.version))
          }
          onClose={() => setEditing(null)}
          renderCompanyField={(props) => (
            <CompanyPicker {...props} workspaceId={workspaceId} />
          )}
          footerActions={
            isSignInNeeded ? reauthentication : conflictActions || undefined
          }
        />
      )}
    </>
  );
}
