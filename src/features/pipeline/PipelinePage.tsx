import { useState } from "react";
import {
  Plus,
  Search,
  LayoutGrid,
  List,
  SlidersHorizontal,
  ChevronDown,
  ArrowUpRight,
} from "lucide-react";
import { PipelineBoard } from "./PipelineBoard";
import { Button } from "../../shared/ui/Button";
import { PageHeading } from "../../shared/ui/PageHeading";
import { filterDeals, formatMoney, summarizeDeals, type Deal } from "./model";
export function PipelinePage({
  deals,
  onOpen,
  onCreate,
}: {
  deals: readonly Deal[];
  onOpen: (deal: Deal) => void;
  onCreate: (stage?: Deal["stage"]) => void;
}) {
  const [query, setQuery] = useState("");
  const [owner, setOwner] = useState("all");
  const [view, setView] = useState<"board" | "table">("board");
  const [showClosed, setShowClosed] = useState(false);
  const filtered = filterDeals(deals, query, owner).filter(
    (deal) => showClosed || (deal.stage !== "Won" && deal.stage !== "Lost"),
  );
  const summary = summarizeDeals(deals);
  return (
    <>
      <PageHeading
        title="Sales pipeline"
        description="Good relationships. Clear next steps."
      >
        <Button variant="primary" onClick={() => onCreate()}>
          <Plus size={16} /> New deal
        </Button>
      </PageHeading>
      <div className="pipeline-summary">
        <span>
          <span className="live-dot" /> {summary.openCount} open deals
        </span>
        <span>
          <strong>{formatMoney(summary.openValue)}</strong> pipeline value
        </span>
        <span>
          <strong>{summary.missingAction}</strong> need a next action
        </span>
        <span className="summary-note">
          All values in USD <ArrowUpRight size={13} />
        </span>
      </div>
      <section className="pipeline-surface" aria-label="Sales pipeline">
        <div className="pipeline-toolbar">
          <span className="pipeline-name">
            Main pipeline <ChevronDown size={14} />
          </span>
          <span className="divider" />
          <div className="view-switch" aria-label="Pipeline view">
            <Button
              aria-pressed={view === "board"}
              onClick={() => setView("board")}
            >
              <LayoutGrid size={14} /> Board
            </Button>
            <Button
              aria-pressed={view === "table"}
              onClick={() => setView("table")}
            >
              <List size={14} /> Table
            </Button>
          </div>
          <div className="toolbar-end">
            <label className="search">
              <Search size={15} />
              <input
                aria-label="Search deals"
                placeholder="Search deals…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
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
          <span aria-live="polite">{filtered.length} deals</span>
        </div>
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
      <p className="workspace-footnote">
        A little context goes a long way. Open a deal to update its stage,
        owner, or next action.
      </p>
    </>
  );
}
