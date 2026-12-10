import { useEffect, useMemo, useState } from "react";
import {
  SearchPalette,
  type PaletteAction,
  type SearchHit,
} from "../features/search";
import {
  createServerTasksApi,
  useTaskEditor,
  type RecordRef,
} from "../features/tasks";

type WorkspaceCommandsProps = {
  workspaceId: string;
  currentUserId: string;
  onOpenRecord: (record: RecordRef) => void;
  onGoTo: (
    page: "home" | "pipeline" | "companies" | "contacts" | "settings",
  ) => void;
};

/** Ctrl or Cmd+K: search everything and jump to the things you do most. */
export function WorkspaceCommands({
  workspaceId,
  currentUserId,
  onOpenRecord,
  onGoTo,
}: WorkspaceCommandsProps) {
  const [isOpen, setIsOpen] = useState(false);
  const api = useMemo(() => createServerTasksApi(workspaceId), [workspaceId]);
  const taskEditor = useTaskEditor(api, currentUserId);
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setIsOpen(true);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  function handleAction(action: PaletteAction) {
    setIsOpen(false);
    if (action === "new-task") taskEditor.open(null);
    else onGoTo(action.slice(3) as Parameters<typeof onGoTo>[0]);
  }
  function handleOpenHit(hit: SearchHit) {
    setIsOpen(false);
    // Tasks and notes open the record they belong to, where they can be changed.
    if (hit.type === "company" || hit.type === "contact" || hit.type === "deal")
      onOpenRecord({ type: hit.type, id: hit.id });
    else if (hit.recordType && hit.recordId)
      onOpenRecord({ type: hit.recordType, id: hit.recordId });
    else onGoTo("home");
  }
  return (
    <>
      {isOpen && (
        <SearchPalette
          workspaceId={workspaceId}
          onAction={handleAction}
          onOpenHit={handleOpenHit}
          onClose={() => setIsOpen(false)}
        />
      )}
      {taskEditor.dialog}
    </>
  );
}
