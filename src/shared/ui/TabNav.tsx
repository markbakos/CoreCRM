import "./tab-nav.css";

type Tab = { id: string; label: string; href: string };

type TabNavProps = {
  label: string;
  tabs: readonly Tab[];
  currentId: string;
};

/** Links between sibling sections of one page. */
export function TabNav({ label, tabs, currentId }: TabNavProps) {
  return (
    <nav aria-label={label} className="ui-tab-nav">
      {tabs.map((tab) => (
        <a
          key={tab.id}
          href={tab.href}
          aria-current={tab.id === currentId ? "page" : undefined}
        >
          {tab.label}
        </a>
      ))}
    </nav>
  );
}
