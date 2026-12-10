import {
  useRef,
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
} from "react";
import "./tabs.css";

type Tab = { id: string; label: string };

type TabsProps = {
  /** Accessible name of the tab list. */
  label: string;
  tabs: readonly Tab[];
  value: string;
  onValueChange: (id: string) => void;
  /** Prefix that links each tab to its panel; give the matching `TabPanel`s the same one. */
  idPrefix: string;
};

/** Switches between panels of one page without leaving it. Pair with `TabPanel`. */
export function Tabs({
  label,
  tabs,
  value,
  onValueChange,
  idPrefix,
}: TabsProps) {
  const list = useRef<HTMLDivElement>(null);
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = tabs.findIndex((tab) => tab.id === value);
    const next = {
      ArrowRight: (current + 1) % tabs.length,
      ArrowLeft: (current - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onValueChange(tabs[next]!.id);
    list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  }
  return (
    <div
      ref={list}
      role="tablist"
      aria-label={label}
      className="ui-tabs"
      onKeyDown={handleKeyDown}
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={`${idPrefix}-tab-${tab.id}`}
          aria-selected={tab.id === value}
          aria-controls={`${idPrefix}-panel-${tab.id}`}
          tabIndex={tab.id === value ? 0 : -1}
          onClick={() => onValueChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

type TabPanelProps = ComponentPropsWithoutRef<"div"> & {
  idPrefix: string;
  tabId: string;
  value: string;
};

/** Stays mounted while hidden, so drafts and scroll positions survive a switch. */
export function TabPanel({ idPrefix, tabId, value, ...props }: TabPanelProps) {
  return (
    <div
      {...props}
      role="tabpanel"
      id={`${idPrefix}-panel-${tabId}`}
      aria-labelledby={`${idPrefix}-tab-${tabId}`}
      hidden={tabId !== value}
    />
  );
}
