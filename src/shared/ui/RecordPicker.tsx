import { useCallback, useId, useRef, useState } from "react";
import { useCursorPage, type CursorPage } from "../hooks/useCursorPage";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { Button } from "./Button";
import * as Collection from "./Collection";
import { FormField } from "./FormField";
import { Popover } from "./Popover";
import { SearchField } from "./SearchField";
import { Notice } from "./Notice";

type PickerOption = { id: string; name: string };
type RecordPickerProps<T extends PickerOption> = {
  label: string;
  noneLabel: string;
  searchPlaceholder: string;
  emptyMessage: string;
  // The currently chosen record. A pending name shows while it is being looked up.
  selected: { id: string; name: string | null } | null;
  hasLookupFailed?: boolean;
  load: (
    query: string,
    after: string | null,
    signal: AbortSignal,
  ) => Promise<CursorPage<T>>;
  onChange: (item: T | null) => void;
  disabled?: boolean;
};

export function RecordPicker<T extends PickerOption>({
  label,
  noneLabel,
  searchPlaceholder,
  emptyMessage,
  selected,
  hasLookupFailed = false,
  load,
  onChange,
  disabled = false,
}: RecordPickerProps<T>) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const search = useDebouncedValue(query);
  const noun = label.toLowerCase();
  const loadPage = useCallback(
    (after: string | null, signal: AbortSignal) =>
      isOpen
        ? load(search, after, signal)
        : Promise.resolve({ items: [], total: 0, nextCursor: null }),
    [load, search, isOpen],
  );
  const page = useCursorPage(`${search}:${isOpen}`, loadPage);
  const triggerLabel = selected
    ? (selected.name ??
      (hasLookupFailed ? `${label} unavailable` : `Loading ${noun}…`))
    : noneLabel;
  function choose(item: T | null) {
    onChange(item);
    popup.current?.hidePopover();
    setQuery("");
    trigger.current?.focus();
  }
  return (
    <div className="company-picker">
      <FormField label={label}>
        <Button
          ref={trigger}
          disabled={disabled}
          popoverTarget={id}
          aria-haspopup="dialog"
          aria-label={`Choose ${noun}: ${triggerLabel}`}
        >
          {triggerLabel}
        </Button>
      </FormField>
      {hasLookupFailed && selected && (
        <Notice variant="error">
          Could not load the linked {noun}. You can keep the current link or
          choose another one.
        </Notice>
      )}
      <Popover
        ref={popup}
        id={id}
        aria-label={`Choose ${noun}`}
        className="record-picker"
        onToggle={(event) =>
          setIsOpen(event.currentTarget.matches(":popover-open"))
        }
      >
        <SearchField
          aria-label={`Find ${noun}`}
          placeholder={searchPlaceholder}
          value={query}
          maxLength={100}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
        />
        <Button variant="text" onClick={() => choose(null)}>
          {noneLabel}
        </Button>
        {page.isLoading ? (
          <p role="status">Loading…</p>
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
            {!page.data?.items.length && <p>{emptyMessage}</p>}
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
