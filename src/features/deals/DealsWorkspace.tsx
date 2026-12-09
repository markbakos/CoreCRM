import type { ReactNode } from "react";
import { useState } from "react";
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
} from "./model";
import { useDealBoard } from "./useDealBoard";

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
};

export function DealsWorkspace({
  workspaceId,
  currentUserId,
  api,
  onReauthenticate,
  banner,
  onDealSaved,
}: DealsWorkspaceProps) {
  const board = useDealBoard(api);
  const [view, setView] = useState<"board" | "table">("board");
  const [showClosed, setShowClosed] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [failure, setFailure] = useState<number | null>(null);

  if (board.setup.status === "loading")
    return (
      <p role="status" className="list-message">
        Loading pipeline…
      </p>
    );
  if (board.setup.status === "error")
    return (
      <div role="alert" className="list-message">
        <p>{board.setup.message}</p>
        <Button onClick={board.reloadSetup}>Retry</Button>
      </div>
    );

  const { settings, members, pipelines } = board.setup.value;
  const pipeline = pipelines.find((item) => item.id === board.pipelineId);
  if (!pipeline)
    return (
      <div className="empty">
        <h2>No pipeline yet</h2>
        <p>
          {settings.role === "member"
            ? "Ask a workspace owner or admin to create a pipeline."
            : "Create a pipeline in workspace settings to start tracking deals."}
        </p>
      </div>
    );

  const stages = [...pipeline.stages].sort((a, b) => a.position - b.position);
  const visibleStages = stages.filter(
    (stage) => showClosed || stage.kind === "open",
  );
  const visibleIds = new Set(visibleStages.map((stage) => stage.id));
  const shown = board.deals.filter((deal) => visibleIds.has(deal.stageId));
  const stageName = (id: string) =>
    stages.find((stage) => stage.id === id)?.name ?? "—";
  const open = board.deals.filter(
    (deal) =>
      stages.find((stage) => stage.id === deal.stageId)?.kind === "open",
  );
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
    fields: DealFields & { stageId: string; archived: boolean },
  ) {
    if (!editing) return false;
    setSaveError(null);
    setFailure(null);
    const { stageId, archived, ...rest } = fields;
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
      board.applySaved(saved);
      onDealSaved?.();
      board.setNotice({ kind: "info", text: `${saved.title} saved.` });
      return true;
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "Could not save. Try again.",
      );
      setFailure(error instanceof RequestError ? error.status : null);
      return false;
    }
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
            <label className="owner-filter">
              <SlidersHorizontal size={14} aria-hidden="true" />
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
            </label>
          </div>
        </div>
        <div className="results-line">
          <label>
            <input
              type="checkbox"
              checked={showClosed}
              onChange={(event) => setShowClosed(event.target.checked)}
            />{" "}
            Include won & lost
          </label>
          <label>
            <input
              type="checkbox"
              checked={board.filters.archived === "include"}
              onChange={(event) =>
                board.setFilters({
                  ...board.filters,
                  archived: event.target.checked ? "include" : "exclude",
                })
              }
            />{" "}
            Include archived
          </label>
          <span className="pipeline-summary">
            <strong>{formatTotals(totalsByCurrency(open))}</strong> open value{" "}
            <span aria-hidden="true">·</span>{" "}
            {open.filter((deal) => !deal.nextAction).length} without a next
            action <span aria-hidden="true">·</span>{" "}
            <span aria-live="polite">{shown.length} shown</span>
          </span>
        </div>
        {board.notice && (
          <p
            role={board.notice.kind === "error" ? "alert" : "status"}
            className={board.notice.kind === "error" ? "error" : "sr-only"}
          >
            {board.notice.text}
          </p>
        )}
        {board.isTruncated && (
          <p role="status" className="record-notice">
            Showing the first 1,000 deals. Narrow the search or owner filter to
            see the rest.
          </p>
        )}
        {board.dealsState === "loading" ? (
          <p role="status" className="list-message">
            Loading deals…
          </p>
        ) : board.dealsState === "error" ? (
          <div role="alert" className="list-message">
            <p>{board.dealsError}</p>
            <Button onClick={board.reloadDeals}>Retry</Button>
          </div>
        ) : shown.length === 0 && view === "table" ? (
          <div className="empty">
            <Search size={26} aria-hidden="true" />
            <h2>No deals found</h2>
            <p>
              {filtering
                ? "Try a different search or owner filter."
                : "Create a deal to start your pipeline."}
            </p>
            <Button onClick={() => createDeal()}>New deal</Button>
          </div>
        ) : view === "board" ? (
          <>
            {board.deals.length === 0 && (
              <p className="list-message">
                {filtering
                  ? "No deals match this search."
                  : "No deals yet. Add one to a stage to begin."}
              </p>
            )}
            <DealBoard
              stages={visibleStages}
              moveTargets={stages}
              deals={shown}
              onOpen={openDeal}
              onCreate={createDeal}
              onMove={board.moveDeal}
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
                header: "Next action",
                render: (deal) => deal.nextAction || "No next action",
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
          stages={stages}
          members={members}
          error={saveError}
          footerActions={actions}
          onSave={handleSave}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
