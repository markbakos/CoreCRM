import { useId, useRef, type ReactNode } from "react";
import { Button } from "./Button";
import { Popover } from "./Popover";
import "./menu.css";

type ActionMenuItem = {
  id: string;
  label: string;
  icon?: ReactNode;
} & (
  | { href: string; onSelect?: never }
  | { onSelect: () => void; href?: never; isDisabled?: boolean }
);

type ActionMenuProps = {
  /** Accessible name of the trigger and the popup. */
  label: string;
  /** What the trigger shows: an avatar and a name, an icon, or text. */
  trigger: ReactNode;
  items: readonly ActionMenuItem[];
};

/** A trigger that opens a short list of links and actions, and closes after one is chosen. */
export function ActionMenu({ label, trigger, items }: ActionMenuProps) {
  const id = useId();
  const popup = useRef<HTMLDivElement>(null);
  return (
    <>
      <Button
        className="ui-menu-trigger"
        popoverTarget={id}
        aria-haspopup="dialog"
        aria-label={label}
      >
        {trigger}
      </Button>
      <Popover ref={popup} id={id} aria-label={label} className="ui-menu">
        <ul>
          {items.map((item) => (
            <li key={item.id}>
              {item.href !== undefined ? (
                <a
                  className="ui-menu-item"
                  href={item.href}
                  onClick={() => popup.current?.hidePopover()}
                >
                  {item.icon}
                  {item.label}
                </a>
              ) : (
                <button
                  type="button"
                  className="ui-menu-item"
                  disabled={item.isDisabled}
                  onClick={() => {
                    popup.current?.hidePopover();
                    item.onSelect();
                  }}
                >
                  {item.icon}
                  {item.label}
                </button>
              )}
            </li>
          ))}
        </ul>
      </Popover>
    </>
  );
}
