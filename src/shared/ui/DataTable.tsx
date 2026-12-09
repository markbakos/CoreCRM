import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { TableScroll } from "./TableScroll";

type DataTableProps<T> = Omit<ComponentPropsWithoutRef<"table">, "children"> & {
  items: readonly T[];
  getId: (item: T) => string;
  columns: readonly {
    id: string;
    header: ReactNode;
    render: (item: T) => ReactNode;
  }[];
  caption: string;
  empty: ReactNode;
};

export function DataTable<T>({
  items,
  getId,
  columns,
  caption,
  empty,
  ...props
}: DataTableProps<T>) {
  if (!items.length) return <>{empty}</>;

  return (
    <TableScroll>
      <table {...props}>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.id} scope="col">
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={getId(item)}>
              {columns.map((column) => (
                <td key={column.id}>{column.render(item)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}
