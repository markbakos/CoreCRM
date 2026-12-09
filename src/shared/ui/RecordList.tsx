import * as Collection from "./Collection";
import { SearchField } from "./SearchField";
import { useState, type ReactNode, type ComponentProps } from "react";
import { Plus } from "lucide-react";
import { Button } from "./Button";
import { DataTable } from "./DataTable";
import { PageHeading } from "./PageHeading";
import { EmptyState } from "./EmptyState";
import { CheckboxField, InlineField } from "./ToolbarFields";
type RecordListProps<T> = {
  title: string;
  description?: string;
  icon?: ReactNode;
  createLabel: string;
  onCreate: () => void;
  items: readonly T[];
  getId: (item: T) => string;
  getSearchText: (item: T) => string;
  isArchived: (item: T) => boolean;
  compare: (left: T, right: T) => number;
  columns: ComponentProps<typeof DataTable<T>>["columns"];
  children?: ReactNode;
};
export function RecordList<T>({
  title,
  description,
  icon,
  createLabel,
  onCreate,
  items,
  getId,
  getSearchText,
  isArchived,
  compare,
  columns,
  children,
}: RecordListProps<T>) {
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [page, setPage] = useState(0);
  const [direction, setDirection] = useState<"asc" | "desc">("asc");
  const normalized = query.trim().toLocaleLowerCase();
  const filtered = items
    .filter(
      (item) =>
        (showArchived || !isArchived(item)) &&
        getSearchText(item).toLocaleLowerCase().includes(normalized),
    )
    .sort(
      (left, right) => (direction === "asc" ? 1 : -1) * compare(left, right),
    );
  const pageSize = 25;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages - 1);
  return (
    <>
      <PageHeading
        title={title}
        description={description}
        icon={icon}
        count={filtered.length}
      >
        <Button variant="primary" onClick={onCreate}>
          <Plus size={16} aria-hidden="true" />
          {createLabel}
        </Button>
      </PageHeading>
      {children}
      <Collection.Root aria-label={title}>
        <Collection.Toolbar>
          <SearchField
            aria-label={`Search ${title.toLowerCase()}`}
            placeholder={`Search ${title.toLowerCase()}…`}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
            }}
          />
          <InlineField label="Sort by name">
            <select
              aria-label="Sort by name"
              value={direction}
              onChange={(event) => {
                setDirection(event.target.value === "desc" ? "desc" : "asc");
                setPage(0);
              }}
            >
              <option value="asc">A–Z</option>
              <option value="desc">Z–A</option>
            </select>
          </InlineField>
          <CheckboxField
            label="Include archived"
            checked={showArchived}
            onChange={(event) => {
              setShowArchived(event.target.checked);
              setPage(0);
            }}
          />
        </Collection.Toolbar>
        <DataTable
          items={filtered.slice(
            currentPage * pageSize,
            (currentPage + 1) * pageSize,
          )}
          getId={getId}
          columns={columns}
          caption={`${filtered.length} ${title.toLowerCase()} · ${showArchived ? "active and archived" : "active only"}`}
          empty={
            <EmptyState
              title={query ? "No matching records" : "No records yet"}
              description={
                query
                  ? "Try a different search or clear your filters."
                  : `Use ${createLabel.toLowerCase()} to add your first record.`
              }
            >
              {query && (
                <Button
                  onClick={() => {
                    setQuery("");
                    setPage(0);
                  }}
                >
                  Clear search
                </Button>
              )}
            </EmptyState>
          }
        />
        <Collection.Pagination
          canPrevious={currentPage > 0}
          canNext={currentPage + 1 < totalPages}
          onPrevious={() => setPage(currentPage - 1)}
          onNext={() => setPage(currentPage + 1)}
        >
          Page {currentPage + 1} of {totalPages}
        </Collection.Pagination>
      </Collection.Root>
    </>
  );
}
