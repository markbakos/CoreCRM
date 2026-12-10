import { useId, useState, type ReactNode } from "react";
import { TabPanel, Tabs } from "./Tabs";
import "./editor-tabs.css";

type EditorTab = { id: string; label: string; content: ReactNode };

type EditorTabsProps = {
  label: string;
  tabs: readonly EditorTab[];
};

/** Splits an editor into panels that all stay mounted, so a draft is never lost by switching. */
export function EditorTabs({ label, tabs }: EditorTabsProps) {
  const idPrefix = useId();
  const [value, setValue] = useState(tabs[0]!.id);
  return (
    <>
      {tabs.length > 1 && (
        <Tabs
          label={label}
          tabs={tabs}
          value={value}
          onValueChange={setValue}
          idPrefix={idPrefix}
        />
      )}
      {tabs.map((tab) => (
        <TabPanel
          key={tab.id}
          idPrefix={idPrefix}
          tabId={tab.id}
          value={value}
          className="ui-editor-panel"
        >
          {tab.content}
        </TabPanel>
      ))}
    </>
  );
}
