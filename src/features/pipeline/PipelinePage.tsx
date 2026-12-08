import type { MutationResult } from "../../shared/lib/mutationResult";
import { useState } from "react";
import {
  Plus,
  Search,
  LayoutGrid,
  List,
  SlidersHorizontal,
  Columns3,
} from "lucide-react";
import { PipelineBoard } from "./PipelineBoard";
import { Button } from "../../shared/ui/Button";
import { SearchField } from "../../shared/ui/SearchField";
import { ViewSwitcher } from "../../shared/ui/ViewSwitcher";
import { PageHeading } from "../../shared/ui/PageHeading";
import {
  filterDeals,
  formatMoney,
  summarizeDeals,
  type Deal,
  type DealMove,
} from "./model";
export function PipelinePage({
  deals,
  onOpen,
  onCreate,
  onMove,
}: {
  deals: readonly Deal[];
  onOpen: (deal: Deal) => void;
  onCreate: (stage?: Deal["stage"]) => void;
  onMove: (move: DealMove) => MutationResult;
}) {
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [owner, setOwner] = useState("all");
  const [view, setView] = useState<"board" | "table">("board");
  const [showClosed, setShowClosed] = useState(false);
  const filtered = filterDeals(deals, query, owner).filter(
    (deal) => showClosed || (deal.stage !== "Won" && deal.stage !== "Lost"),
  );
  const summary = summarizeDeals(deals);
  function handleMove(move: DealMove) {
    const title = deals.find((deal) => deal.id === move.id)?.title ?? "Deal";
    const result = onMove(move);
    setNotice(
      result.ok
        ? `${title} moved to ${move.stage}.`
        : `Move not saved. ${title} stayed in its original position.`,
    );
    return result;
  }
  return (
    <>
      <PageHeading
        title="Sales pipeline"
        icon={<Columns3 size={18} aria-hidden="true" />}
        count={summary.openCount}
      >
        <Button variant="primary" onClick={() => onCreate()}>
          <Plus size={16} /> New deal
        </Button>
      </PageHeading>
      <section className="pipeline-surface" aria-label="Sales pipeline">
        <div className="pipeline-toolbar">
          <span className="pipeline-name">Main pipeline</span>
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
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <label className="owner-filter">
              <SlidersHorizontal size={14} />
              <select
                aria-label="Filter by owner"
                value={owner}
                onChange={(event) => setOwner(event.target.value)}
              >
                <option value="all">All owners</option>
                <option>Alex Morgan</option>
                <option>Jamie Chen</option>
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
          <span className="pipeline-summary">
            <strong>{formatMoney(summary.openValue)}</strong> open value{" "}
            <span aria-hidden="true">·</span> {summary.missingAction} without a
            next action <span aria-hidden="true">·</span>{" "}
            <span aria-live="polite">{filtered.length} shown</span>{" "}
            <span className="summary-currency">USD</span>
          </span>
        </div>
        <p className="sr-only" role="status">
          {notice}
        </p>
        {filtered.length === 0 ? (
          <div className="empty">
            <Search size={26} />
            <h2>No deals found</h2>
            <p>
              {deals.length
                ? "Try a different search or owner filter."
                : "Create a deal to start your pipeline."}
            </p>
            <Button
              onClick={() => {
                setQuery("");
                setOwner("all");
              }}
            >
              Clear filters
            </Button>
          </div>
        ) : view === "board" ? (
          <PipelineBoard
            deals={filtered}
            showClosed={showClosed}
            onOpen={onOpen}
            onCreate={onCreate}
            onMove={handleMove}
          />
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Deal</th>
                  <th>Company</th>
                  <th>Stage</th>
                  <th>Value · USD</th>
                  <th>Next action</th>
                  <th>Owner</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((deal) => (
                  <tr key={deal.id}>
                    <td>
                      <Button
                        className="text-button"
                        onClick={() => onOpen(deal)}
                      >
                        {deal.title}
                      </Button>
                    </td>
                    <td>{deal.company}</td>
                    <td>{deal.stage}</td>
                    <td>{formatMoney(deal.amount)}</td>
                    <td>{deal.nextAction || "No next action"}</td>
                    <td>{deal.owner}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
