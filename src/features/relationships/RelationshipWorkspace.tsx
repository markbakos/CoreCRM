import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Building2, Plus, Users } from "lucide-react";
import { Button } from "../../shared/ui/Button";
import { PageHeading } from "../../shared/ui/PageHeading";
import { SearchField } from "../../shared/ui/SearchField";
import { DataTable } from "../../shared/ui/DataTable";
import { CheckboxMenu } from "../../shared/ui/CheckboxMenu";
import * as Collection from "../../shared/ui/Collection";
import { useCursorPage } from "../../shared/hooks/useCursorPage";
import { useDebouncedValue } from "../../shared/hooks/useDebouncedValue";
import { RequestError } from "../../shared/lib/apiRequest";
import { useToast } from "../../shared/ui/Toast";
import { Notice, StatusMessage } from "../../shared/ui/Notice";
import { EmptyState, ErrorState } from "../../shared/ui/EmptyState";
import { CheckboxField } from "../../shared/ui/ToolbarFields";
import type { FilterNode } from "../../shared/ui/FilterBuilder";
import type { EditorLookups, Tag } from "../fields";
import { RecordActivity } from "../timeline";
import {
  BulkMenu,
  FilterPanel,
  ViewBar,
  createView,
  deleteView,
  queryRecords,
  runBulk,
  toConfig,
  toFilterFields,
  updateViewConfig,
  useListLookups,
  type BulkAction,
  type ListConfig,
  type SavedView,
  type Sort,
} from "../views";
import { CompanyEditor } from "./CompanyEditor";
import { CompanyPicker } from "./CompanyPicker";
import { ContactEditor } from "./ContactEditor";
import {
  companyRecordSchema,
  contactRecordSchema,
  getCompany,
  getContact,
  saveCompany,
  saveContact,
  type CompanyRecord,
  type ContactRecord,
} from "./api";
import type { Company, Contact } from "./model";
import {
  contactCountColumn,
  defaultColumnIds,
  nameColumn,
  optionalColumns,
  statusColumn,
  type Resource,
} from "./recordColumns";

const messageOf = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;

export type RelationshipFilters = {
  q: string;
  sort: "asc" | "desc";
  archived: "exclude" | "include";
};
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
  /** Owners and admins can share views and make one the default. */
  canShareViews: boolean;
  // A record to open as soon as the page has loaded, e.g. from search or a task.
  openId?: string | null;
  onOpenHandled?: () => void;
};

const entityOf = (resource: Resource) =>
  resource === "companies" ? ("company" as const) : ("contact" as const);
const sameJson = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const emptyCompany = (id: string): Company => ({
  id,
  name: "",
  domain: "",
  industry: "",
  notes: "",
  archivedAt: null,
  custom: {},
  tagIds: [],
});
const emptyContact = (id: string): Contact => ({
  id,
  name: "",
  email: "",
  phone: "",
  jobTitle: "",
  companyId: null,
  notes: "",
  archivedAt: null,
  methods: [],
  custom: {},
  tagIds: [],
});

export function RelationshipWorkspace({
  workspaceId,
  resource,
  filters,
  onFiltersChange,
  onReauthenticate,
  currentUserId,
  canEditAnyNote,
  canShareViews,
  openId,
  onOpenHandled,
}: RelationshipWorkspaceProps) {
  const entity = entityOf(resource);
  const toast = useToast();
  const { state: lookupState, reload: reloadLookups } = useListLookups(
    workspaceId,
    entity,
  );
  const lookups = lookupState.status === "ready" ? lookupState.value : null;
  const [extraTags, setExtraTags] = useState<Tag[]>([]);

  // What the person changed on top of the URL's search and archived switch.
  const [filter, setFilter] = useState<FilterNode | undefined>();
  const [sortOverride, setSortOverride] = useState<Sort[] | null>(null);
  const [columnIds, setColumnIds] = useState<string[] | null>(null);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const search = useDebouncedValue(filters.q);
  const sort: Sort[] = sortOverride ?? [{ field: "name", dir: filters.sort }];
  const archived = filters.archived;

  const columnOptions = useMemo(
    () =>
      lookups
        ? optionalColumns(
            resource,
            lookups.fields,
            lookups.members,
            lookups.queryFields,
          )
        : [],
    [lookups, resource],
  );
  const shownIds =
    columnIds ?? (lookups ? defaultColumnIds(resource, lookups.fields) : []);
  const columns = useMemo(
    () => [
      nameColumn({ resource, onOpen: (item) => open(item) }),
      ...columnOptions.filter((column) => shownIds.includes(column.id)),
      ...(resource === "companies" ? [contactCountColumn] : []),
      statusColumn,
    ],
    // `open` only sets state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [columnOptions, shownIds.join(","), resource],
  );

  const config: ListConfig = {
    ...(filter ? { filter } : {}),
    sort,
    columns: shownIds,
    q: search,
    archived,
  };
  const listKey = JSON.stringify([workspaceId, resource, config]);
  const load = useCallback(
    (after: string | null, signal: AbortSignal) =>
      queryRecords<CompanyRecord | ContactRecord>(
        workspaceId,
        entity,
        // Page loads depend on the key below; the config is read from it.
        JSON.parse(listKey)[2] as ListConfig,
        after,
        resource === "companies" ? companyRecordSchema : contactRecordSchema,
        signal,
      ),
    [workspaceId, entity, resource, listKey],
  );
  const page = useCursorPage<CompanyRecord | ContactRecord>(listKey, load);

  // Selection belongs to one list state: change the filter and it starts over.
  const selectionKey = JSON.stringify([
    workspaceId,
    resource,
    filter,
    search,
    archived,
  ]);
  const [selection, setSelection] = useState({
    key: selectionKey,
    ids: new Set<string>(),
    isAllMatching: false,
  });
  const selected =
    selection.key === selectionKey
      ? selection
      : { key: selectionKey, ids: new Set<string>(), isAllMatching: false };
  const items = page.data?.items ?? [];
  const total = page.data?.total ?? 0;

  const [editing, setEditing] = useState<Editable | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSignInNeeded, setIsSignInNeeded] = useState(false);
  const [hasConflict, setHasConflict] = useState(false);
  const [notice, setNotice] = useState("");
  const [isBulkBusy, setIsBulkBusy] = useState(false);
  const title = resource === "companies" ? "Companies" : "Contacts";
  const noun = resource === "companies" ? "company" : "contact";

  // Editors still open when the lookups failed to load; the warning above explains what is missing.
  const known = lookups?.tags ?? [];
  const editorLookups: EditorLookups = {
    fields: lookups?.fields ?? [],
    members: lookups?.members ?? [],
    tags: [
      ...known,
      ...extraTags.filter((t) => !known.some((x) => x.id === t.id)),
    ] as Tag[],
    defaultCurrency: lookups?.defaultCurrency ?? "USD",
    onTagCreated: (tag) => setExtraTags((all) => [...all, tag]),
  };

  // A shared default view opens first, once, when nothing in the address asks for something else.
  const appliedDefault = useRef(false);
  useEffect(() => {
    if (!lookups || appliedDefault.current) return;
    appliedDefault.current = true;
    const view = lookups.views.find((item) => item.isDefault);
    if (view && !filters.q && filters.archived === "exclude") applyView(view);
    // Runs once per loaded lookups.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookups]);

  function applyView(view: SavedView | null) {
    setActiveViewId(view?.id ?? null);
    const next = view ? toConfig(view) : null;
    setFilter(next?.filter);
    setSortOverride(next && next.sort.length ? next.sort : null);
    setColumnIds(next && next.columns.length ? next.columns : null);
    onFiltersChange({
      ...filters,
      q: next?.q ?? "",
      archived: next?.archived === "exclude" || !next ? "exclude" : "include",
      sort: next?.sort[0]?.field === "name" ? next.sort[0].dir : "asc",
    });
  }
  const activeView =
    lookups?.views.find((view) => view.id === activeViewId) ?? null;
  const isViewChanged = activeView
    ? !sameJson(filter, activeView.config.filter) ||
      !sameJson(sortOverride ?? [], activeView.config.sort) ||
      !sameJson(columnIds ?? [], activeView.config.columns) ||
      search !== (activeView.config.q ?? "") ||
      (archived === "include") !== (activeView.config.archived !== "exclude")
    : !!filter || !!sortOverride || !!columnIds;

  function open(record: CompanyRecord | ContactRecord) {
    setSaveError(null);
    setIsSignInNeeded(false);
    setHasConflict(false);
    const tagIds = record.tags.map((tag) => tag.id);
    setEditing(
      "domain" in record
        ? {
            kind: "company",
            record: { ...record, tagIds },
            version: record.version,
            contactCount: record.contactCount,
          }
        : {
            kind: "contact",
            record: { ...record, tagIds },
            version: record.version,
          },
    );
  }
  function create() {
    setSaveError(null);
    setIsSignInNeeded(false);
    setHasConflict(false);
    const id = crypto.randomUUID();
    setEditing(
      resource === "companies"
        ? { kind: "company", record: emptyCompany(id), contactCount: 0 }
        : { kind: "contact", record: emptyContact(id) },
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
      open(
        editing.kind === "company"
          ? await getCompany(workspaceId, editing.record.id)
          : await getContact(workspaceId, editing.record.id),
      );
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "Could not load the latest version.",
      );
    }
  }
  async function handleSave(
    action: () => Promise<{ tagError?: string | undefined }>,
  ) {
    setSaveError(null);
    setIsSignInNeeded(false);
    setHasConflict(false);
    try {
      const { tagError } = await action();
      setNotice("Record saved.");
      if (tagError)
        toast({ message: `Saved, but the tags were not updated: ${tagError}` });
      page.reset();
      reloadLookups();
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

  function handleSort(field: string) {
    const current = sort[0];
    setSortOverride([
      {
        field,
        dir: current?.field === field && current.dir === "asc" ? "desc" : "asc",
      },
    ]);
  }
  function toggleColumn(id: string, isShown: boolean) {
    setColumnIds(
      isShown ? [...shownIds, id] : shownIds.filter((item) => item !== id),
    );
  }

  const inverse: Partial<Record<BulkAction["type"], BulkAction["type"]>> = {
    archive: "restore",
    restore: "archive",
    add_tag: "remove_tag",
    remove_tag: "add_tag",
  };
  async function handleBulk(action: BulkAction) {
    const everything = selected.isAllMatching;
    if (
      everything &&
      action.type === "archive" &&
      !window.confirm(
        `Archive every ${noun} that matches (${page.data?.total ?? "all"})? You can undo this for a short while.`,
      )
    )
      return;
    setIsBulkBusy(true);
    try {
      const result = await runBulk(
        workspaceId,
        entity,
        everything
          ? {
              ...(filter ? { filter } : {}),
              ...(search ? { q: search } : {}),
              archived,
            }
          : { ids: [...selected.ids] },
        action,
      );
      const changedIds = result.results
        .filter((r) => r.ok && r.changed)
        .map((r) => r.id);
      const nameOf = (id: string) =>
        items.find((item) => item.id === id)?.name ?? "a record";
      const problems = result.results
        .filter((r) => !r.ok)
        .slice(0, 3)
        .map((r) => `${nameOf(r.id)}: ${r.error ?? "not changed"}`)
        .join("; ");
      const failed = result.failed
        ? ` ${result.failed} could not be changed (${problems}${result.failed > 3 ? "; …" : ""}).`
        : "";
      const undoType = inverse[action.type];
      toast({
        message: `Changed ${changedIds.length} of ${result.requested} ${result.requested === 1 ? noun : resource}.${failed}`,
        durationMs: 30_000,
        action:
          undoType && changedIds.length
            ? {
                label: "Undo",
                onAction: () => {
                  const back = { ...action, type: undoType } as BulkAction;
                  void runBulk(
                    workspaceId,
                    entity,
                    { ids: changedIds },
                    back,
                  ).then(
                    (undone) => {
                      page.refresh();
                      if (undone.failed)
                        toast({
                          message: `${undone.failed} could not be changed back.`,
                        });
                    },
                    () => toast({ message: "Could not undo that change." }),
                  );
                },
              }
            : undefined,
      });
      setSelection({ key: selectionKey, ids: new Set(), isAllMatching: false });
      page.refresh();
    } catch (error) {
      toast({
        message:
          error instanceof Error
            ? error.message
            : "That change could not be made.",
      });
    } finally {
      setIsBulkBusy(false);
    }
  }

  const conflictActions = hasConflict && editing?.version && (
    <Button onClick={() => void loadLatest()}>Load latest version</Button>
  );
  const reauthentication = (
    <Button onClick={onReauthenticate}>Sign in again</Button>
  );
  const isFiltered = !!filters.q || !!filter;
  const empty = (
    <EmptyState title={isFiltered ? "No matching records" : "No records yet"}>
      {isFiltered ? (
        <Button
          onClick={() => {
            setFilter(undefined);
            onFiltersChange({ ...filters, q: "" });
          }}
        >
          Clear search and filters
        </Button>
      ) : (
        <Button onClick={create}>New {noun}</Button>
      )}
    </EmptyState>
  );
  const filterFields = lookups
    ? toFilterFields(lookups.queryFields, {
        members: lookups.members,
        tags: editorLookups.tags,
      })
    : [];
  const selectedCount = selected.ids.size;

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
          New {noun}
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
          {lookups && (
            <>
              <FilterPanel
                fields={filterFields}
                value={filter}
                onApply={(next) => setFilter(next)}
              />
              <CheckboxMenu
                label="Columns"
                options={columnOptions.map((c) => ({
                  id: c.id,
                  label: c.header,
                }))}
                selectedIds={new Set(shownIds)}
                onToggle={toggleColumn}
                onSelectAll={() => setColumnIds(columnOptions.map((c) => c.id))}
                onReset={() => setColumnIds(null)}
              />
              <ViewBar
                views={lookups.views}
                activeId={activeViewId}
                isChanged={isViewChanged}
                canShare={canShareViews}
                onSelect={(id) =>
                  applyView(
                    lookups.views.find((view) => view.id === id) ?? null,
                  )
                }
                onUpdate={async () => {
                  if (!activeView) return;
                  try {
                    await updateViewConfig(workspaceId, activeView, config);
                    toast({ message: "View updated." });
                  } catch (error) {
                    toast({
                      message: messageOf(error, "Could not update the view."),
                    });
                  }
                  reloadLookups();
                }}
                onCreate={async (input) => {
                  const view = await createView(workspaceId, entity, {
                    ...input,
                    config,
                  });
                  setActiveViewId(view.id);
                  reloadLookups();
                }}
                onDelete={async () => {
                  if (!activeView) return;
                  try {
                    await deleteView(workspaceId, activeView);
                    applyView(null);
                  } catch (error) {
                    toast({
                      message: messageOf(error, "Could not delete the view."),
                    });
                  }
                  reloadLookups();
                }}
              />
            </>
          )}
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
        {lookupState.status === "error" && (
          <Notice variant="warning" isPageLevel>
            Filters, views and custom fields could not be loaded.{" "}
            {lookupState.message}{" "}
            <Button size="sm" onClick={reloadLookups}>
              Retry
            </Button>
          </Notice>
        )}
        <Collection.SelectionBar
          count={selectedCount}
          totalMatching={total}
          isAllMatching={selected.isAllMatching}
          onSelectAllMatching={() =>
            setSelection({ ...selected, isAllMatching: true })
          }
          onClear={() =>
            setSelection({
              key: selectionKey,
              ids: new Set(),
              isAllMatching: false,
            })
          }
        >
          {lookups && (
            <BulkMenu
              selectionLabel={
                selected.isAllMatching
                  ? `${total} ${total === 1 ? noun : resource}`
                  : `${selectedCount} ${selectedCount === 1 ? noun : resource}`
              }
              tags={editorLookups.tags}
              fields={lookups.fields.filter((f) => !f.archivedAt)}
              members={lookups.members}
              defaultCurrency={lookups.defaultCurrency}
              isBusy={isBulkBusy}
              showsArchived={archived === "include"}
              onRun={(action) => void handleBulk(action)}
            />
          )}
        </Collection.SelectionBar>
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
            items={items}
            getId={(item) => item.id}
            caption={`${total} ${title.toLowerCase()} · ${archived === "include" ? "active and archived" : "active only"}`}
            empty={empty}
            columns={columns}
            sort={{
              key: sort[0]?.field ?? null,
              direction: sort[0]?.dir ?? "asc",
              onSort: handleSort,
            }}
            selection={{
              selectedIds: selected.isAllMatching
                ? new Set(items.map((item) => item.id))
                : selected.ids,
              onToggle: (id, isSelected) => {
                const ids = new Set(selected.ids);
                if (isSelected) ids.add(id);
                else ids.delete(id);
                setSelection({ key: selectionKey, ids, isAllMatching: false });
              },
              onTogglePage: (isSelected) => {
                const ids = new Set(selected.ids);
                for (const item of items) {
                  if (isSelected) ids.add(item.id);
                  else ids.delete(item.id);
                }
                setSelection({ key: selectionKey, ids, isAllMatching: false });
              },
              getLabel: (item) => `Select ${item.name}`,
            }}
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
          workspaceId={workspaceId}
          lookups={editorLookups}
          company={editing.record}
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
          workspaceId={workspaceId}
          lookups={editorLookups}
          contact={editing.record}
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
