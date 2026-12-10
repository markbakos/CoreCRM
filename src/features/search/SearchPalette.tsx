import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Building2,
  CalendarCheck,
  CircleCheck,
  Columns3,
  Handshake,
  ListPlus,
  Settings,
  StickyNote,
  Users,
} from "lucide-react";
import { useDebouncedValue } from "../../shared/hooks/useDebouncedValue";
import {
  CommandPalette,
  type PaletteGroup,
} from "../../shared/ui/CommandPalette";
import { searchWorkspace, type SearchHit } from "./api";

export type PaletteAction =
  | "new-task"
  | "go-home"
  | "go-pipeline"
  | "go-companies"
  | "go-contacts"
  | "go-settings";
const actions: { id: PaletteAction; label: string; icon: ReactNode }[] = [
  {
    id: "new-task",
    label: "New task",
    icon: <ListPlus size={16} aria-hidden="true" />,
  },
  {
    id: "go-home",
    label: "Go to My day",
    icon: <CalendarCheck size={16} aria-hidden="true" />,
  },
  {
    id: "go-pipeline",
    label: "Go to Pipeline",
    icon: <Columns3 size={16} aria-hidden="true" />,
  },
  {
    id: "go-companies",
    label: "Go to Companies",
    icon: <Building2 size={16} aria-hidden="true" />,
  },
  {
    id: "go-contacts",
    label: "Go to Contacts",
    icon: <Users size={16} aria-hidden="true" />,
  },
  {
    id: "go-settings",
    label: "Go to Settings",
    icon: <Settings size={16} aria-hidden="true" />,
  },
];
const hitIcon: Record<SearchHit["type"], ReactNode> = {
  company: <Building2 size={16} aria-hidden="true" />,
  contact: <Users size={16} aria-hidden="true" />,
  deal: <Handshake size={16} aria-hidden="true" />,
  task: <CircleCheck size={16} aria-hidden="true" />,
  note: <StickyNote size={16} aria-hidden="true" />,
};
const groupLabel: Record<SearchHit["type"], string> = {
  company: "Companies",
  contact: "Contacts",
  deal: "Deals",
  task: "Tasks",
  note: "Notes",
};

type SearchPaletteProps = {
  workspaceId: string;
  onAction: (action: PaletteAction) => void;
  onOpenHit: (hit: SearchHit) => void;
  onClose: () => void;
};

/** Finds records and tasks by any part of their text, and offers the things you do most. */
export function SearchPalette({
  workspaceId,
  onAction,
  onOpenHit,
  onClose,
}: SearchPaletteProps) {
  const [query, setQuery] = useState("");
  const term = useDebouncedValue(query.trim());
  const [result, setResult] = useState<{
    term: string;
    hits: SearchHit[];
    error: boolean;
  } | null>(null);
  useEffect(() => {
    if (!term) return;
    const controller = new AbortController();
    searchWorkspace(workspaceId, term, controller.signal).then(
      (hits) => {
        if (!controller.signal.aborted) setResult({ term, hits, error: false });
      },
      () => {
        if (!controller.signal.aborted)
          setResult({ term, hits: [], error: true });
      },
    );
    return () => controller.abort();
  }, [workspaceId, term]);

  const isSearching = query.trim() !== "";
  const isCurrent = result?.term === term && term === query.trim();
  const hits = useMemo(
    () => (isSearching && isCurrent ? (result?.hits ?? []) : []),
    [isSearching, isCurrent, result],
  );
  const byId = useMemo(
    () => new Map(hits.map((hit) => [`${hit.type}:${hit.id}`, hit])),
    [hits],
  );
  const needle = query.trim().toLowerCase();
  const groups: PaletteGroup[] = [
    {
      id: "actions",
      label: "Actions",
      items: actions
        .filter((action) => action.label.toLowerCase().includes(needle))
        .map((action) => ({
          id: `action:${action.id}`,
          label: action.label,
          icon: action.icon,
        })),
    },
    ...(["company", "contact", "deal", "task", "note"] as const).map(
      (type) => ({
        id: type,
        label: groupLabel[type],
        items: hits
          .filter((hit) => hit.type === type)
          .map((hit) => ({
            id: `${hit.type}:${hit.id}`,
            label: hit.title,
            description: hit.subtitle || undefined,
            icon: hitIcon[type],
          })),
      }),
    ),
  ];
  const status = !isSearching
    ? undefined
    : !isCurrent
      ? "Searching…"
      : result?.error
        ? "Search is unavailable. Try again."
        : hits.length === 0 && groups[0]!.items.length === 0
          ? `Nothing found for “${query.trim()}”.`
          : undefined;
  return (
    <CommandPalette
      label="Search CoreCRM"
      placeholder="Search records, tasks and notes, or type an action…"
      query={query}
      onQueryChange={setQuery}
      groups={groups}
      statusText={status}
      onClose={onClose}
      onSelect={(id) => {
        if (id.startsWith("action:")) onAction(id.slice(7) as PaletteAction);
        else {
          const hit = byId.get(id);
          if (hit) onOpenHit(hit);
        }
      }}
    />
  );
}
