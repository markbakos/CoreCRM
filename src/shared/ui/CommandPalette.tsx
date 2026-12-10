import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Search } from "lucide-react";
import "./command-palette.css";

export type PaletteItem = {
  id: string;
  label: string;
  description?: string;
  icon?: ReactNode;
};
export type PaletteGroup = {
  id: string;
  label: string;
  items: readonly PaletteItem[];
};

type CommandPaletteProps = {
  /** Accessible name of the dialog and the search box. */
  label: string;
  placeholder?: string;
  query: string;
  onQueryChange: (query: string) => void;
  groups: readonly PaletteGroup[];
  /** Shown instead of the list while results load or when there are none. */
  statusText?: string;
  onSelect: (itemId: string) => void;
  onClose: () => void;
};

/** A search box over grouped results, driven entirely from the keyboard. Filtering is the caller's job. */
export function CommandPalette({
  label,
  placeholder,
  query,
  onQueryChange,
  groups,
  statusText,
  onSelect,
  onClose,
}: CommandPaletteProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const listId = useId();
  const [activeIndex, setActiveIndex] = useState(0);
  const flat = groups.flatMap((group) => group.items);
  const active = flat[Math.min(activeIndex, flat.length - 1)];
  const optionId = (id: string) => `${listId}-${id}`;

  useEffect(() => {
    const element = dialog.current;
    const previousFocus = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected)
        previousFocus.focus();
    };
  }, []);
  useEffect(() => setActiveIndex(0), [groups]);
  useEffect(() => {
    if (active)
      document
        .getElementById(optionId(active.id))
        ?.scrollIntoView({ block: "nearest" });
  });

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!flat.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % flat.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + flat.length) % flat.length);
    } else if (event.key === "Enter" && active) {
      event.preventDefault();
      onSelect(active.id);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="ui-palette"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="ui-palette-search">
        <Search size={16} aria-hidden="true" />
        <input
          role="combobox"
          aria-label={label}
          aria-expanded={flat.length > 0}
          aria-controls={listId}
          aria-activedescendant={active ? optionId(active.id) : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={handleKeyDown}
        />
      </div>
      <div
        id={listId}
        role="listbox"
        aria-label={label}
        className="ui-palette-list"
      >
        {groups
          .filter((group) => group.items.length > 0)
          .map((group) => (
            <div key={group.id} role="group" aria-label={group.label}>
              <p className="ui-palette-group" aria-hidden="true">
                {group.label}
              </p>
              {group.items.map((item) => (
                <div
                  key={item.id}
                  id={optionId(item.id)}
                  role="option"
                  aria-selected={item.id === active?.id}
                  className="ui-palette-option"
                  onPointerMove={() =>
                    setActiveIndex(
                      flat.findIndex((entry) => entry.id === item.id),
                    )
                  }
                  onClick={() => onSelect(item.id)}
                >
                  {item.icon}
                  <span className="ui-palette-text">
                    <span>{item.label}</span>
                    {item.description && <small>{item.description}</small>}
                  </span>
                </div>
              ))}
            </div>
          ))}
      </div>
      {statusText && (
        <p role="status" className="ui-palette-status">
          {statusText}
        </p>
      )}
    </dialog>
  );
}
