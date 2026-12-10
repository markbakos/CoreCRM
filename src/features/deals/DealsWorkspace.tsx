import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import {
  Columns3,
  LayoutGrid,
  List,
  Plus,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { RequestError } from "../../shared/lib/apiRequest";
import { Button } from "../../shared/ui/Button";
import { DataTable } from "../../shared/ui/DataTable";
import { PageHeading } from "../../shared/ui/PageHeading";
import { SearchField } from "../../shared/ui/SearchField";
import { ViewSwitcher } from "../../shared/ui/ViewSwitcher";
import type { DealFields, DealsApi } from "./api";
import { DealBoard } from "./DealBoard";
import { DealEditor, type DealEditorProps } from "./DealEditor";
import {
  formatMoney,
  formatTotals,
  totalsByCurrency,
  type Deal,
  type DealMove,
} from "./model";
import { useDealBoard } from "./useDealBoard";
import { Notice, StatusMessage } from "../../shared/ui/Notice";
import { EmptyState, ErrorState } from "../../shared/ui/EmptyState";
import { VisuallyHidden } from "../../shared/ui/VisuallyHidden";
import { CheckboxMenu } from "../../shared/ui/CheckboxMenu";
import { CheckboxField, InlineField } from "../../shared/ui/ToolbarFields";
import { useToast } from "../../shared/ui/Toast";
import { useTasksRevision } from "../tasks";
import { RecordActivity } from "../timeline";
import { formatCustomValue, setRecordTags, type Tag } from "../fields";
import { useListLookups } from "../views";

type Editing =
  | { kind: "new"; stageId: string; requestId: string }
  | { kind: "existing"; deal: Deal };

type DealsWorkspaceProps = {
  workspaceId: string;
  currentUserId: string;
  api: DealsApi;
  onReauthenticate: () => void;
  // Shown under the page heading, e.g. a getting-started panel.
  banner?: ReactNode;
  onDealSaved?: () => void;
  // A deal to open as soon as the board has loaded, e.g. from search or a task.
  openDealId?: string | null;
  onOpenDealHandled?: () => void;
};

export function DealsWorkspace({
  workspaceId,
  currentUserId,
  api,
  onReauthenticate,
  banner,
  onDealSaved,
  openDealId,
  onOpenDealHandled,
}: DealsWorkspaceProps) {
  const board = useDealBoard(api);
  const { state: lookupState, reload: reloadLookups } = useListLookups(
    workspaceId,
    "deal",
  );
  const [extraTags, setExtraTags] = useState<Tag[]>([]);
  const toast = useToast();
  const tasksRevision = useTasksRevision();
  const { reloadDeals } = board;
  // A task that was added, finished or moved changes a card's next step.
  useEffect(() => {
    if (tasksRevision > 0) reloadDeals();
  }, [tasksRevision, reloadDeals]);
  const [view, setView] = useState<"board" | "table">("board");
  // Per-stage choices the user made; stages without one follow the default (open stages shown).
  const [stageChoices, setStageChoices] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [failure, setFailure] = useState<number | null>(null);
  const { selectPipeline } = board;
  useEffect(() => {
    if (!openDealId) return;
    let isCurrent = true;
    api.getDeal(openDealId).then(
      (deal) => {
        if (!isCurrent) return;
        selectPipeline(deal.pipelineId);
        setSaveError(null);
        setFailure(null);
        setEditing({ kind: "existing", deal });
        onOpenDealHandled?.();
      },
      () => {
        if (isCurrent) onOpenDealHandled?.();
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [openDealId, api, selectPipeline, onOpenDealHandled]);

  if (board.setup.status === "loading")
    return <StatusMessage>Loading pipeline…</StatusMessage>;
  if (board.setup.status === "error")
    return (
      <ErrorState message={board.setup.message} onRetry={board.reloadSetup} />
    );

  const { settings, members, pipelines } = board.setup.value;
  const pipeline = pipelines.find((item) => item.id === board.pipelineId);
  if (!pipeline)
    return (
      <EmptyState
        title="No pipeline yet"
        description={
          settings.role === "member"
            ? "Ask a workspace owner or admin to create a pipeline."
            : "Create a pipeline in workspace settings to start tracking deals."
        }
      />
    );

  const stages = [...pipeline.stages].sort((a, b) => a.position - b.position);
  const isStageShown = (stage: (typeof stages)[number]) =>
    stageChoices[stage.id] ?? stage.kind === "open";
  const visibleStages = stages.filter(isStageShown);
  const visibleIds = new Set(visibleStages.map((stage) => stage.id));
  const shown = board.deals.filter((deal) => visibleIds.has(deal.stageId));
  const stageName = (id: string) =>
    stages.find((stage) => stage.id === id)?.name ?? "—";
  const open = board.deals.filter(
    (deal) =>
      stages.find((stage) => stage.id === deal.stageId)?.kind === "open",
  );
  const lookups = lookupState.status === "ready" ? lookupState.value : null;
  const memberRefs = members.map((member) => ({
    userId: member.userId,
    name: member.name,
  }));
  const editorLookups = {
    fields: lookups?.fields ?? [],
    members: memberRefs,
    tags: [
      ...(lookups?.tags ?? []),
      ...extraTags.filter(
        (tag) => !lookups?.tags.some((known) => known.id === tag.id),
      ),
    ] as Tag[],
    defaultCurrency: settings.defaultCurrency,
    onTagCreated: (tag: Tag) => setExtraTags((all) => [...all, tag]),
  };
  // Up to two pinned fields show on every card, as a quick read of the deal.
  const pinned = (lookups?.fields ?? [])
    .filter((field) => field.pinned && !field.archivedAt)
    .slice(0, 2);
  const cardDetails = (deal: Deal) =>
    pinned.flatMap((field) => {
      const text = formatCustomValue(field, deal.custom[field.key], {
        members: memberRefs,
      });
      return text ? [`${field.label}: ${text}`] : [];
    });
  const filtering = !!board.filters.q || !!board.filters.ownerId;
  const firstStage = stages.find((stage) => stage.kind === "open") ?? stages[0];

  function openDeal(deal: Deal) {
    setSaveError(null);
    setFailure(null);
    setEditing({ kind: "existing", deal });
  }
  function createDeal(stageId?: string) {
    const stage = stageId ?? firstStage?.id;
    if (!stage) return;
    setSaveError(null);
    setFailure(null);
    setEditing({ kind: "new", stageId: stage, requestId: crypto.randomUUID() });
  }
  async function handleSave(
    fields: DealFields & {
      stageId: string;
      archived: boolean;
      tagIds: string[];
    },
  ) {
    if (!editing) return false;
    setSaveError(null);
    setFailure(null);
    const { stageId, archived, tagIds, ...rest } = fields;
    try {
      const saved =
        editing.kind === "new"
          ? await api.createDeal({
              ...rest,
              stageId,
              requestId: editing.requestId,
            })
          : await api.updateDeal(editing.deal.id, {
              ...rest,
              archivedAt: archived
                ? (editing.deal.archivedAt ?? new Date().toISOString())
                : null,
              expectedVersion: editing.deal.version,
            });
      const sameTags =
        saved.tags.length === tagIds.length &&
        tagIds.every((id) => saved.tags.some((tag) => tag.id === id));
      let shown = saved;
      if (!sameTags) {
        try {
          await setRecordTags(workspaceId, "deal", saved.id, tagIds);
          shown = await api.getDeal(saved.id);
          reloadLookups();
        } catch (error) {
          toast({
            message: `Saved, but the tags were not updated: ${
              error instanceof Error ? error.message : "try again."
            }`,
          });
        }
      }
      board.applySaved(shown);
      onDealSaved?.();
      board.setNotice({ kind: "info", text: `${saved.title} saved.` });
      if (
        editing.kind === "existing" &&
        !!saved.archivedAt !== !!editing.deal.archivedAt
      )
        toast({
          message: saved.archivedAt
            ? `Archived “${saved.title}”.`
            : `Restored “${saved.title}”.`,
          action: {
            label: "Undo",
            onAction: () => {
              void api
                .updateDeal(saved.id, {
                  title: saved.title,
                  companyId: saved.companyId,
                  contactId: saved.contactId,
                  ownerId: saved.ownerId,
                  amountMinor: saved.amountMinor,
                  currency: saved.currency,
                  expectedCloseOn: saved.expectedCloseOn,
                  closeReason: saved.closeReason,
                  notes: saved.notes,
                  archivedAt: editing.deal.archivedAt,
                  expectedVersion: saved.version,
                })
                .then(board.applySaved, (error: unknown) =>
                  board.setNotice({
                    kind: "error",
                    text:
                      error instanceof Error
                        ? error.message
                        : "Could not undo.",
                  }),
                );
            },
          },
        });
      return true;
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "Could not save. Try again.",
      );
      setFailure(error instanceof RequestError ? error.status : null);
      return false;
    }
  }
  function handleMove(move: DealMove, stageName: string) {
    const previous = board.deals.find((deal) => deal.id === move.id);
    const peers = board.deals.filter(
      (deal) => deal.stageId === previous?.stageId,
    );
    const after = peers[peers.findIndex((deal) => deal.id === move.id) + 1];
    const isMoved = board.moveDeal(move, stageName);
    if (isMoved && previous && previous.stageId !== move.stageId)
      toast({
        message: `Moved “${previous.title}” to ${stageName}.`,
        action: {
          label: "Undo",
          onAction: () =>
            board.moveDeal(
              {
                id: move.id,
                stageId: previous.stageId,
                beforeId: after?.id ?? null,
              },
              stageName === ""
                ? ""
                : (stages.find((stage) => stage.id === previous.stageId)
                    ?.name ?? ""),
            ),
        },
      });
    return isMoved;
  }
  async function loadLatest() {
    if (editing?.kind !== "existing") return;
    if (!window.confirm("Replace your draft with the latest saved version?"))
      return;
    try {
      openDeal(await api.getDeal(editing.deal.id));
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "Could not load the latest version.",
      );
    }
  }

  const actions: DealEditorProps["footerActions"] =
    failure === 401 ? (
      <Button onClick={onReauthenticate}>Sign in again</Button>
    ) : failure === 409 && editing?.kind === "existing" ? (
      <Button onClick={() => void loadLatest()}>Load latest version</Button>
    ) : undefined;
  const editorDeal = editing?.kind === "existing" ? editing.deal : null;

  return (
    <>
      <PageHeading
        title="Pipeline"
        icon={<Columns3 size={18} aria-hidden="true" />}
        count={open.length}
      >
        <Button variant="primary" onClick={() => createDeal()}>
          <Plus size={16} /> New deal
        </Button>
      </PageHeading>
      {banner}
      <section className="pipeline-surface" aria-label={pipeline.name}>
        <div className="pipeline-toolbar">
          {pipelines.length > 1 ? (
            <select
              aria-label="Pipeline"
              className="pipeline-name"
              value={pipeline.id}
              onChange={(event) => board.selectPipeline(event.target.value)}
            >
              {pipelines.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="pipeline-name">{pipeline.name}</span>
          )}
          <span className="divider" />
          <ViewSwitcher
            label="Pipeline view"
            value={view}
            onChange={setView}
            options={[
              {
                value: "board",
                label: "Board",
                icon: <LayoutGrid size={14} aria-hidden="true" />,
              },
              {
                value: "table",
                label: "Table",
                icon: <List size={14} aria-hidden="true" />,
              },
            ]}
          />
          <div className="toolbar-end">
            <SearchField
              aria-label="Search deals"
              placeholder="Search deals…"
              maxLength={100}
              value={board.filters.q}
              onChange={(event) =>
                board.setFilters({ ...board.filters, q: event.target.value })
              }
            />
            <InlineField
              icon={<SlidersHorizontal size={14} aria-hidden="true" />}
            >
              <select
                aria-label="Filter by owner"
                value={board.filters.ownerId}
                onChange={(event) =>
                  board.setFilters({
                    ...board.filters,
                    ownerId: event.target.value,
                  })
                }
              >
                <option value="">All owners</option>
                {members.map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.userId === currentUserId
                      ? `${member.name} (you)`
                      : member.name}
                  </option>
                ))}
              </select>
            </InlineField>
          </div>
        </div>
        <div className="results-line">
          <CheckboxMenu
            label="Stages"
            options={stages.map(({ id, name }) => ({ id, label: name }))}
            selectedIds={new Set(visibleStages.map((stage) => stage.id))}
            onToggle={(id, isSelected) =>
              setStageChoices({ ...stageChoices, [id]: isSelected })
            }
            onSelectAll={() =>
              setStageChoices(
                Object.fromEntries(stages.map((stage) => [stage.id, true])),
              )
            }
            onReset={() => setStageChoices({})}
          />
          <CheckboxField
            label="Include archived"
            checked={board.filters.archived === "include"}
            onChange={(event) =>
              board.setFilters({
                ...board.filters,
                archived: event.target.checked ? "include" : "exclude",
              })
            }
          />
          <span className="pipeline-summary">
            <strong>{formatTotals(totalsByCurrency(open))}</strong> open value{" "}
            <span aria-hidden="true">·</span>{" "}
            {open.filter((deal) => !deal.nextTask).length} without a next task{" "}
            <span aria-hidden="true">·</span>{" "}
            <span aria-live="polite">{shown.length} shown</span>
          </span>
        </div>
        {lookupState.status === "error" && (
          <Notice variant="warning" isPageLevel>
            Custom fields and tags could not be loaded. {lookupState.message}{" "}
            <Button size="sm" onClick={reloadLookups}>
              Retry
            </Button>
          </Notice>
        )}
        {board.notice &&
          (board.notice.kind === "error" ? (
            <Notice variant="error" isPageLevel>
              {board.notice.text}
            </Notice>
          ) : (
            <VisuallyHidden role="status">{board.notice.text}</VisuallyHidden>
          ))}
        {board.isTruncated && (
          <Notice variant="warning" isPageLevel>
            Showing the first 1,000 deals. Narrow the search or owner filter to
            see the rest.
          </Notice>
        )}
        {board.dealsState === "loading" ? (
          <StatusMessage>Loading deals…</StatusMessage>
        ) : board.dealsState === "error" ? (
          <ErrorState message={board.dealsError} onRetry={board.reloadDeals} />
        ) : shown.length === 0 && view === "table" ? (
          <EmptyState
            icon={<Search size={26} aria-hidden="true" />}
            title="No deals found"
            description={
              filtering
                ? "Try a different search or owner filter."
                : "Create a deal to start your pipeline."
            }
          >
            <Button onClick={() => createDeal()}>New deal</Button>
          </EmptyState>
        ) : view === "board" ? (
          <>
            {board.deals.length === 0 && (
              <StatusMessage>
                {filtering
                  ? "No deals match this search."
                  : "No deals yet. Add one to a stage to begin."}
              </StatusMessage>
            )}
            <DealBoard
              cardDetails={cardDetails}
              stages={visibleStages}
              moveTargets={stages}
              deals={shown}
              onOpen={openDeal}
              onCreate={createDeal}
              onMove={handleMove}
            />
          </>
        ) : (
          <DataTable
            items={shown}
            getId={(deal) => deal.id}
            caption={`${shown.length} deals in ${pipeline.name}`}
            empty={null}
            columns={[
              {
                id: "deal",
                header: "Deal",
                render: (deal) => (
                  <Button variant="text" onClick={() => openDeal(deal)}>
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
                render: (deal) => formatMoney(deal.amountMinor, deal.currency),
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
            ]}
          />
        )}
      </section>
      {editing && (
        <DealEditor
          key={editorDeal ? `${editorDeal.id}:${editorDeal.version}` : "new"}
          workspaceId={workspaceId}
          deal={editorDeal}
          initial={{
            stageId: editing.kind === "new" ? editing.stageId : "",
            currency: settings.defaultCurrency,
            ownerId: currentUserId,
          }}
          lookups={editorLookups}
          stages={stages}
          members={members}
          closeReasons={settings.closeReasons}
          activity={
            editorDeal ? (
              <RecordActivity
                workspaceId={workspaceId}
                currentUserId={currentUserId}
                canEditAnyNote={settings.role !== "member"}
                record={{ type: "deal", id: editorDeal.id }}
                recordName={editorDeal.title}
              />
            ) : undefined
          }
          error={saveError}
          footerActions={actions}
          onSave={handleSave}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
