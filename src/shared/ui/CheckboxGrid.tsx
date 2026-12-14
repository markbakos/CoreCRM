import type { ComponentPropsWithoutRef } from "react";
import { TableScroll } from "./TableScroll";
import { VisuallyHidden } from "./VisuallyHidden";
import "./checkbox-grid.css";

type Line = { id: string; label: string };
type CheckboxGridProps = Omit<
  ComponentPropsWithoutRef<"table">,
  "children" | "onChange"
> & {
  /** Names the grid for screen readers. */
  caption: string;
  rows: readonly Line[];
  columns: readonly Line[];
  /** Ticked cells, written `rowId:columnId`. */
  selected: ReadonlySet<string>;
  onChange: (next: ReadonlySet<string>) => void;
};

/** Rows crossed with columns, one checkbox in each cell: for choices such as who may do what. */
export function CheckboxGrid({
  caption,
  rows,
  columns,
  selected,
  onChange,
  className,
  ...props
}: CheckboxGridProps) {
  const toggle = (cell: string, isOn: boolean) => {
    const next = new Set(selected);
    if (isOn) next.add(cell);
    else next.delete(cell);
    onChange(next);
  };
  return (
    <TableScroll>
      <table
        className={`ui-checkbox-grid ${className ?? ""}`.trim()}
        {...props}
      >
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">
              <VisuallyHidden>Item</VisuallyHidden>
            </th>
            {columns.map((column) => (
              <th key={column.id} scope="col">
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <th scope="row">{row.label}</th>
              {columns.map((column) => {
                const cell = `${row.id}:${column.id}`;
                return (
                  <td key={column.id}>
                    <input
                      type="checkbox"
                      aria-label={`${row.label}, ${column.label}`}
                      checked={selected.has(cell)}
                      onChange={(event) =>
                        toggle(cell, event.currentTarget.checked)
                      }
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}
