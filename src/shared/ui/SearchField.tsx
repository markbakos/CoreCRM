import type { ComponentProps } from "react";
import { Search } from "lucide-react";
export type SearchFieldProps = Omit<ComponentProps<"input">, "type"> & {
  "aria-label": string;
  containerClassName?: string;
};
export function SearchField({
  containerClassName = "",
  ...props
}: SearchFieldProps) {
  return (
    <label className={`search ${containerClassName}`.trim()}>
      <Search size={15} aria-hidden="true" />
      <input type="search" {...props} />
    </label>
  );
}
