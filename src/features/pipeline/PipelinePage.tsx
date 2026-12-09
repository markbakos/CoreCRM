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
import { InlineField, CheckboxField } from "../../shared/ui/ToolbarFields";
import { TableScroll } from "../../shared/ui/TableScroll";
import { VisuallyHidden } from "../../shared/ui/VisuallyHidden";
import { EmptyState } from "../../shared/ui/EmptyState";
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
            <InlineField
              icon={<SlidersHorizontal size={14} aria-hidden="true" />}
            >
              <select
                aria-label="Filter by owner"
                value={owner}
                onChange={(event) => setOwner(event.target.value)}
              >
                <option value="all">All owners</option>
                <option>Alex Morgan</option>
                <option>Jamie Chen</option>
              </select>
            </InlineField>
          </div>
        </div>
        <div className="results-line">
          <CheckboxField
            label="Include won & lost"
            checked={showClosed}
            onChange={(event) => setShowClosed(event.target.checked)}
          />
          <span className="pipeline-summary">
            <strong>{formatMoney(summary.openValue)}</strong> open value{" "}
            <span aria-hidden="true">·</span> {summary.missingAction} without a
            next action <span aria-hidden="true">·</span>{" "}
            <span aria-live="polite">{filtered.length} shown</span>{" "}
            <span className="summary-currency">USD</span>
          </span>
        </div>
        <VisuallyHidden role="status">{notice}</VisuallyHidden>
        {filtered.length === 0 ? (
          <EmptyState
            icon={<Search size={26} aria-hidden="true" />}
            title="No deals found"
            description={
              deals.length
                ? "Try a different search or owner filter."
                : "Create a deal to start your pipeline."
            }
          >
            <Button
              onClick={() => {
                setQuery("");
                setOwner("all");
              }}
            >
              Clear filters
            </Button>
          </EmptyState>
        ) : view === "board" ? (
          <PipelineBoard
            deals={filtered}
            showClosed={showClosed}
            onOpen={onOpen}
            onCreate={onCreate}
            onMove={handleMove}
          />
        ) : (
          <TableScroll>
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
          </TableScroll>
        )}
      </section>
    </>
  );
}
