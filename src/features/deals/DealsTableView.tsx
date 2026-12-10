import { useMemo, useState } from "react";
import { Button } from "../../shared/ui/Button";
import { DataTable } from "../../shared/ui/DataTable";
import * as Collection from "../../shared/ui/Collection";
import { EmptyState, ErrorState } from "../../shared/ui/EmptyState";
import { StatusMessage } from "../../shared/ui/Notice";
import { useCursorPage } from "../../shared/hooks/useCursorPage";
import { useToast } from "../../shared/ui/Toast";
import { type FilterNode } from "../../shared/ui/FilterBuilder";
import { formatCustomValue } from "../fields";
import {
  BulkMenu,
  FilterPanel,
  ViewBar,
  createView,
  deleteView,
  queryRecords,
  toConfig,
  toFilterFields,
  updateViewConfig,
  useBulkRun,
  type Archived,
  type ListConfig,
  type ListLookups,
  type SavedView,
  type Sort,
} from "../views";
import {
  dealSchema,
  formatMoney,
  type Deal,
  type Member,
  type Stage,
} from "./model";

type DealsTableViewProps = {
  workspaceId: string;
  pipelineId: string;
  /** Every stage of the pipeline; the visible ones narrow the list. */
  stages: readonly Stage[];
  visibleStageIds: ReadonlySet<string>;
  members: readonly Member[];
  lookups: ListLookups;
  reloadLookups: () => void;
  canShareViews: boolean;
  /** The toolbar's search and owner choice, and whether archived deals are listed. */
  q: string;
  ownerId: string;
  archived: Archived;
  /** Bumps when a deal was saved or moved elsewhere, so the list reloads. */
  revision: number;
  onOpen: (deal: Deal) => void;
};

const messageOf = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;
const sameJson = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The deals of one pipeline as a table with filters, saved views, sorting and bulk changes. */
export function DealsTableView({
  workspaceId,
  pipelineId,
  stages,
  visibleStageIds,
  members,
  lookups,
  reloadLookups,
  canShareViews,
  q,
  ownerId,
  archived,
  revision,
  onOpen,
}: DealsTableViewProps) {
  const toast = useToast();
  const [filter, setFilter] = useState<FilterNode | undefined>();
  const [sort, setSort] = useState<Sort[]>([]);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const activeView =
    lookups.views.find((view) => view.id === activeViewId) ?? null;

  // The pipeline, the stage chooser and the owner choice narrow the list before the person's filter.
  const scope = useMemo(() => {
    const items: FilterNode[] = [
      { field: "pipelineId", op: "is", value: pipelineId },
    ];
    if (ownerId) items.push({ field: "ownerId", op: "is", value: ownerId });
    if (visibleStageIds.size < stages.length)
      items.push({
        op: "or",
        items: [...visibleStageIds].map((id) => ({
          field: "stageId",
          op: "is",
          value: id,
        })),
      });
    if (filter) items.push(filter);
    return { op: "and", items } as FilterNode;
  }, [pipelineId, ownerId, visibleStageIds, stages.length, filter]);

  const config: ListConfig = { filter, sort, columns: [], q, archived };
  const listKey = JSON.stringify([
    workspaceId,
    scope,
    sort,
    q,
    archived,
    revision,
  ]);
  const load = useMemo(
    () => (after: string | null, signal: AbortSignal) =>
      queryRecords<Deal>(
        workspaceId,
        "deal",
        { ...config, filter: scope },
        after,
        dealSchema,
        signal,
      ),
    // The key stands for everything the query depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [listKey],
  );
  const page = useCursorPage<Deal>(listKey, load);
  const items = page.data?.items ?? [];
  const total = page.data?.total ?? 0;

  const [selection, setSelection] = useState({
    key: listKey,
    ids: new Set<string>(),
    isAllMatching: false,
  });
  const selected =
    selection.key === listKey
      ? selection
      : { key: listKey, ids: new Set<string>(), isAllMatching: false };
  const selectedCount = selected.isAllMatching ? total : selected.ids.size;
  const bulk = useBulkRun({
    workspaceId,
    entity: "deal",
    noun: "deal",
    plural: "deals",
    selection: selected,
    scope: { filter: scope, q, archived },
    total,
    nameOf: (id) => items.find((item) => item.id === id)?.title,
    onChanged: page.refresh,
    onFinished: () =>
      setSelection({ key: listKey, ids: new Set(), isAllMatching: false }),
  });

  const filterFields = useMemo(
    () =>
      toFilterFields(lookups.queryFields, {
        members: lookups.members,
        tags: lookups.tags,
        refs: {
          stageId: stages.map((stage) => ({ id: stage.id, label: stage.name })),
        },
      }).filter((field) => field.key !== "pipelineId"),
    [lookups, stages],
  );

  const stageName = (id: string) =>
    stages.find((stage) => stage.id === id)?.name ?? "—";
  const pinned = lookups.fields.filter((field) => field.pinned).slice(0, 2);
  const isViewChanged = activeView
    ? !sameJson(filter, activeView.config.filter) ||
      !sameJson(sort, activeView.config.sort)
    : !!filter || sort.length > 0;

  function applyView(view: SavedView | null) {
    setActiveViewId(view?.id ?? null);
    const next = view ? toConfig(view) : null;
    setFilter(next?.filter);
    setSort(next?.sort ?? []);
  }
  function handleSort(field: string) {
    const current = sort[0];
    setSort([
      {
        field,
        dir: current?.field === field && current.dir === "asc" ? "desc" : "asc",
      },
    ]);
  }

  return (
    <Collection.Root aria-label="Deals" aria-busy={page.isLoading}>
      <Collection.Toolbar>
        <FilterPanel
          fields={filterFields}
          value={filter}
          onApply={(next) => setFilter(next)}
        />
        <ViewBar
          views={lookups.views}
          activeId={activeViewId}
          isChanged={isViewChanged}
          canShare={canShareViews}
          onSelect={(id) =>
            applyView(lookups.views.find((view) => view.id === id) ?? null)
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
            const view = await createView(workspaceId, "deal", {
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
        <Button onClick={page.refresh} disabled={page.isLoading}>
          Refresh
        </Button>
      </Collection.Toolbar>
      <Collection.SelectionBar
        count={selectedCount}
        totalMatching={total}
        isAllMatching={selected.isAllMatching}
        onSelectAllMatching={() =>
          setSelection({ ...selected, isAllMatching: true })
        }
        onClear={() =>
          setSelection({ key: listKey, ids: new Set(), isAllMatching: false })
        }
      >
        <BulkMenu
          selectionLabel={`${selectedCount} ${selectedCount === 1 ? "deal" : "deals"}`}
          tags={lookups.tags}
          fields={lookups.fields}
          members={lookups.members}
          defaultCurrency={lookups.defaultCurrency}
          isBusy={bulk.isBusy}
          showsArchived={archived === "include"}
          owners={members}
          stages={stages}
          onRun={(action) => void bulk.run(action)}
        />
      </Collection.SelectionBar>
      {page.isLoading ? (
        <StatusMessage>Loading deals…</StatusMessage>
      ) : page.error ? (
        <ErrorState message={page.error.message} onRetry={page.refresh} />
      ) : (
        <DataTable
          items={items}
          getId={(deal) => deal.id}
          caption={`${total} ${total === 1 ? "deal" : "deals"}`}
          empty={
            <EmptyState
              title="No deals found"
              description="Try different filters or search."
            />
          }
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
              setSelection({ key: listKey, ids, isAllMatching: false });
            },
            onTogglePage: (isSelected) => {
              const ids = new Set(selected.ids);
              for (const item of items) {
                if (isSelected) ids.add(item.id);
                else ids.delete(item.id);
              }
              setSelection({ key: listKey, ids, isAllMatching: false });
            },
            getLabel: (deal) => `Select ${deal.title}`,
          }}
          columns={[
            {
              id: "deal",
              header: "Deal",
              sortKey: "title",
              render: (deal) => (
                <Button variant="text" onClick={() => onOpen(deal)}>
                  {deal.title}
                </Button>
              ),
            },
            {
              id: "company",
              header: "Company",
              render: (deal) => deal.companyName ?? "—",
            },
            {
              id: "stage",
              header: "Stage",
              render: (deal) => stageName(deal.stageId),
            },
            {
              id: "value",
              header: "Value",
              sortKey: "amount",
              render: (deal) => formatMoney(deal.amountMinor, deal.currency),
            },
            {
              id: "close",
              header: "Expected close",
              sortKey: "expectedCloseOn",
              render: (deal) => deal.expectedCloseOn ?? "—",
            },
            {
              id: "next",
              header: "Next task",
              render: (deal) => deal.nextTask?.title ?? "No next task",
            },
            {
              id: "owner",
              header: "Owner",
              render: (deal) => deal.ownerName ?? "Unassigned",
            },
            ...pinned.map((field) => ({
              id: `custom.${field.key}`,
              header: field.label,
              render: (deal: Deal) =>
                formatCustomValue(field, deal.custom[field.key], {
                  members: lookups.members,
                }) || "—",
            })),
          ]}
        />
      )}
    </Collection.Root>
  );
}
