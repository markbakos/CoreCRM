import { ArrowDown, ArrowUp } from "lucide-react";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { Button } from "./Button";
import { TableScroll } from "./TableScroll";
import "./data-table.css";

type Column<T> = {
  id: string;
  header: ReactNode;
  render: (item: T) => ReactNode;
  /** Makes the header a button that sorts by this key. */
  sortKey?: string;
};

type DataTableProps<T> = Omit<ComponentPropsWithoutRef<"table">, "children"> & {
  items: readonly T[];
  getId: (item: T) => string;
  columns: readonly Column<T>[];
  caption: string;
  empty: ReactNode;
  sort?: {
    key: string | null;
    direction: "asc" | "desc";
    onSort: (key: string) => void;
  };
  /** Adds a checkbox to every row and to the header. */
  selection?: {
    selectedIds: ReadonlySet<string>;
    onToggle: (id: string, isSelected: boolean) => void;
    onTogglePage: (isSelected: boolean) => void;
    /** Names a row's checkbox for screen readers, such as "Select Acme". */
    getLabel: (item: T) => string;
  };
};

export function DataTable<T>({
  items,
  getId,
  columns,
  caption,
  empty,
  sort,
  selection,
  ...props
}: DataTableProps<T>) {
  if (!items.length) return <>{empty}</>;

  const selectedOnPage = selection
    ? items.filter((item) => selection.selectedIds.has(getId(item))).length
    : 0;
  return (
    <TableScroll className="ui-data-table">
      <table {...props}>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {selection && (
              <th scope="col" className="ui-select-cell">
                <input
                  type="checkbox"
                  aria-label="Select all on this page"
                  checked={selectedOnPage === items.length}
                  ref={(input) => {
                    if (input)
                      input.indeterminate =
                        selectedOnPage > 0 && selectedOnPage < items.length;
                  }}
                  onChange={(event) =>
                    selection.onTogglePage(event.target.checked)
                  }
                />
              </th>
            )}
            {columns.map((column) => {
              const isSorted = !!sort && column.sortKey === sort.key;
              return (
                <th
                  key={column.id}
                  scope="col"
                  aria-sort={
                    isSorted
                      ? sort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : undefined
                  }
                >
                  {sort && column.sortKey ? (
                    <Button
                      variant="text"
                      size="sm"
                      className="ui-sort-button"
                      onClick={() => sort.onSort(column.sortKey!)}
                    >
                      {column.header}
                      {isSorted &&
                        (sort.direction === "asc" ? (
                          <ArrowUp size={14} aria-hidden="true" />
                        ) : (
                          <ArrowDown size={14} aria-hidden="true" />
                        ))}
                    </Button>
                  ) : (
                    column.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const id = getId(item);
            return (
              <tr
                key={id}
                data-selected={
                  selection?.selectedIds.has(id) ? "true" : undefined
                }
              >
                {selection && (
                  <td className="ui-select-cell">
                    <input
                      type="checkbox"
                      aria-label={selection.getLabel(item)}
                      checked={selection.selectedIds.has(id)}
                      onChange={(event) =>
                        selection.onToggle(id, event.target.checked)
                      }
                    />
                  </td>
                )}
                {columns.map((column) => (
                  <td key={column.id}>{column.render(item)}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScroll>
  );
}
