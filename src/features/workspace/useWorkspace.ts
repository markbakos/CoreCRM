import { useRef, useState } from "react";
import { z } from "zod";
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
  function commit(next: Workspace) {
    if (initial.error) return false;
    try {
      snapshot.current = saveWorkspace(next, snapshot.current);
      setWorkspace(next);
      setError(null);
      return true;
    } catch (failure) {
      setError(
        failure instanceof z.ZodError
          ? (failure.issues[0]?.message ?? "Check the record fields.")
          : failure instanceof Error &&
              failure.message.startsWith("This workspace changed")
            ? failure.message
            : "Could not save. Browser storage may be full or unavailable. Your draft is preserved; try again.",
      );
      return false;
    }
  }
  return {
    deals: resolveDeals(workspace),
    companies: workspace.companies,
    contacts: workspace.contacts,
    error,
    clearMutationError,
    saveDeal: (deal: Deal) =>
      commit({ ...workspace, deals: upsertRecord(workspace.deals, deal) }),
    saveCompany: (company: Company) =>
      commit({
        ...workspace,
        companies: upsertRecord(workspace.companies, company),
      }),
    saveContact: (contact: Contact) =>
      commit({
        ...workspace,
        contacts: upsertRecord(workspace.contacts, contact),
      }),
  };
}
