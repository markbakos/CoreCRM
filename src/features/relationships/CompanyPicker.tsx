import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "../../shared/ui/Button";
import { FormField } from "../../shared/ui/FormField";
import { Popover } from "../../shared/ui/Popover";
import { SearchField } from "../../shared/ui/SearchField";
import * as Collection from "../../shared/ui/Collection";
import { useCursorPage } from "../../shared/hooks/useCursorPage";
import { useDebouncedValue } from "../../shared/hooks/useDebouncedValue";
import { getCompanies, getCompany, type CompanyRecord } from "./api";

export type CompanyPickerProps = {
  workspaceId: string;
  value: string | null;
  onChange: (value: string | null) => void;
  disabled: boolean;
};
export function CompanyPicker({
  workspaceId,
  value,
  onChange,
  disabled,
}: CompanyPickerProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const search = useDebouncedValue(query);
  const [selected, setSelected] = useState<CompanyRecord | null>(null);
  const [lookupError, setLookupError] = useState(false);
  useEffect(() => {
    if (!value) return;
    const controller = new AbortController();
    setLookupError(false);
    void getCompany(workspaceId, value, controller.signal).then(
      (item) => {
        if (!controller.signal.aborted) setSelected(item);
      },
      () => {
        if (!controller.signal.aborted) setLookupError(true);
      },
    );
    return () => controller.abort();
  }, [workspaceId, value]);
  const load = useCallback(
    (after: string | null, signal: AbortSignal) =>
      isOpen
        ? getCompanies(
            workspaceId,
            { q: search, sort: "asc", archived: "exclude" },
            after,
            signal,
          )
        : Promise.resolve({ items: [], total: 0, nextCursor: null }),
    [workspaceId, search, isOpen],
  );
  const page = useCursorPage(`${workspaceId}:${search}:${isOpen}`, load);
  const triggerLabel = value
    ? selected?.id === value
      ? selected.name
      : lookupError
        ? "Company unavailable"
        : "Loading company…"
    : "No company";
  function choose(item: CompanyRecord | null) {
    setSelected(item);
    onChange(item?.id ?? null);
    popup.current?.hidePopover();
    setQuery("");
    trigger.current?.focus();
  }
  return (
    <div className="company-picker">
      <FormField label="Company">
        <Button
          ref={trigger}
          disabled={disabled}
          popoverTarget={id}
          aria-haspopup="dialog"
          aria-label={`Choose company: ${triggerLabel}`}
        >
          {triggerLabel}
        </Button>
      </FormField>
      {lookupError && value && (
        <p className="error" role="alert">
          Could not load the linked company. You can keep the current link or
          choose another company.
        </p>
      )}
      <Popover
        ref={popup}
        id={id}
        aria-label="Choose company"
        className="record-picker"
        onToggle={(event) =>
          setIsOpen(event.currentTarget.matches(":popover-open"))
        }
      >
        <SearchField
          aria-label="Find company"
          placeholder="Search companies…"
          value={query}
          maxLength={100}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
        />
        <Button variant="text" onClick={() => choose(null)}>
          No company
        </Button>
        {page.isLoading ? (
          <p role="status">Loading companies…</p>
        ) : page.error ? (
          <div role="alert">
            <p>{page.error.message}</p>
            <Button onClick={page.refresh}>Retry</Button>
          </div>
        ) : (
          <>
            <ul className="picker-options">
              {page.data?.items.map((item) => (
                <li key={item.id}>
                  <Button variant="text" onClick={() => choose(item)}>
                    {item.name}
                  </Button>
                </li>
              ))}
            </ul>
            {!page.data?.items.length && <p>No matching companies.</p>}
            <Collection.Pagination
              canPrevious={page.canPrevious}
              canNext={!!page.data?.nextCursor}
              onPrevious={page.previous}
              onNext={page.next}
            >
              Page {page.page}
            </Collection.Pagination>
          </>
        )}
      </Popover>
    </div>
  );
}
