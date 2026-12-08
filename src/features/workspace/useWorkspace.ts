import type { MutationResult } from "../../shared/lib/mutationResult";
import { useRef, useState } from "react";
import { z } from "zod";
import { moveDealInList, type DealMove } from "../pipeline";
import { loadWorkspace, saveWorkspace } from "./storage";
import {
  resolveDeals,
  upsertRecord,
  type Deal,
  type Company,
  type Contact,
  type Workspace,
} from "./model";
export function useWorkspace() {
  const [initial] = useState(loadWorkspace);
  const [workspace, setWorkspace] = useState(initial.workspace);
  const [error, setError] = useState(initial.error);
  const snapshot = useRef(initial.snapshot);
  function clearMutationError() {
    setError(initial.error);
  }
  function commit(next: Workspace): MutationResult {
    if (initial.error) return { ok: false, error: initial.error };
    try {
      snapshot.current = saveWorkspace(next, snapshot.current);
      setWorkspace(next);
      setError(null);
      return { ok: true };
    } catch (failure) {
      const message =
        failure instanceof z.ZodError
          ? (failure.issues[0]?.message ?? "Check the record fields.")
          : failure instanceof Error &&
              failure.message.startsWith("This workspace changed")
            ? failure.message
            : "Could not save. Browser storage may be full or unavailable. Your changes were not saved; try again.";
      setError(message);
      return { ok: false, error: message };
    }
  }
  return {
    deals: resolveDeals(workspace),
    companies: workspace.companies,
    contacts: workspace.contacts,
    error,
    clearMutationError,
    moveDeal: (move: DealMove) => {
      if (initial.error) return { ok: false, error: initial.error } as const;
      const next = moveDealInList(workspace.deals, move);
      if (!next) {
        const message =
          "The deal or destination changed. Reload the workspace before moving it.";
        setError(message);
        return { ok: false, error: message } as const;
      }
      return commit({ ...workspace, deals: next });
    },
    saveDeal: (deal: Deal) =>
      commit({ ...workspace, deals: upsertRecord(workspace.deals, deal) }).ok,
    saveCompany: (company: Company) =>
      commit({
        ...workspace,
        companies: upsertRecord(workspace.companies, company),
      }).ok,
    saveContact: (contact: Contact) =>
      commit({
        ...workspace,
        contacts: upsertRecord(workspace.contacts, contact),
      }).ok,
  };
}
