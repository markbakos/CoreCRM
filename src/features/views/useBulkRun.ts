import { useState } from "react";
import { useToast } from "../../shared/ui/Toast";
import type { Entity } from "../fields";
import {
  runBulk,
  type Archived,
  type BulkAction,
  type BulkSelection,
} from "./api";
import type { FilterNode } from "../../shared/ui/FilterBuilder";

const inverse: Partial<Record<BulkAction["type"], BulkAction["type"]>> = {
  archive: "restore",
  restore: "archive",
  add_tag: "remove_tag",
  remove_tag: "add_tag",
};

type BulkRunOptions = {
  workspaceId: string;
  entity: Entity;
  /** "company" and "companies", for messages. */
  noun: string;
  plural: string;
  selection: { ids: ReadonlySet<string>; isAllMatching: boolean };
  /** What "everything that matches" means right now. */
  scope: { filter?: FilterNode; q: string; archived: Archived };
  total: number;
  nameOf: (id: string) => string | undefined;
  /** Called after any change, including an undo, so the list can reload. */
  onChanged: () => void;
  /** Called after a run, so the selection can be cleared. */
  onFinished: () => void;
};

/** Runs a change on the selected records and reports what happened, with Undo where one exists. */
export function useBulkRun({
  workspaceId,
  entity,
  noun,
  plural,
  selection,
  scope,
  total,
  nameOf,
  onChanged,
  onFinished,
}: BulkRunOptions) {
  const toast = useToast();
  const [isBusy, setIsBusy] = useState(false);

  async function run(action: BulkAction) {
    const everything = selection.isAllMatching;
    if (
      everything &&
      action.type === "archive" &&
      !window.confirm(
        `Archive every ${noun} that matches (${total})? You can undo this for a short while.`,
      )
    )
      return;
    setIsBusy(true);
    try {
      const target: BulkSelection = everything
        ? {
            ...(scope.filter ? { filter: scope.filter } : {}),
            ...(scope.q ? { q: scope.q } : {}),
            archived: scope.archived,
          }
        : { ids: [...selection.ids] };
      const result = await runBulk(workspaceId, entity, target, action);
      const changedIds = result.results
        .filter((r) => r.ok && r.changed)
        .map((r) => r.id);
      const problems = result.results
        .filter((r) => !r.ok)
        .slice(0, 3)
        .map(
          (r) => `${nameOf(r.id) ?? "a record"}: ${r.error ?? "not changed"}`,
        )
        .join("; ");
      const failed = result.failed
        ? ` ${result.failed} could not be changed (${problems}${result.failed > 3 ? "; …" : ""}).`
        : "";
      const undoType = inverse[action.type];
      toast({
        message: `Changed ${changedIds.length} of ${result.requested} ${result.requested === 1 ? noun : plural}.${failed}`,
        durationMs: 30_000,
        action:
          undoType && changedIds.length
            ? {
                label: "Undo",
                onAction: () => {
                  const back = { ...action, type: undoType } as BulkAction;
                  void runBulk(
                    workspaceId,
                    entity,
                    { ids: changedIds },
                    back,
                  ).then(
                    (undone) => {
                      onChanged();
                      if (undone.failed)
                        toast({
                          message: `${undone.failed} could not be changed back.`,
                        });
                    },
                    () => toast({ message: "Could not undo that change." }),
                  );
                },
              }
            : undefined,
      });
      onFinished();
      onChanged();
    } catch (error) {
      toast({
        message:
          error instanceof Error
            ? error.message
            : "That change could not be made.",
      });
    } finally {
      setIsBusy(false);
    }
  }

  return { run, isBusy };
}
