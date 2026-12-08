import { useState } from "react";
import { loadWorkspace, saveWorkspace } from "./storage";
import type { Deal } from "./model";
export function useWorkspace() {
  const [initial] = useState(loadWorkspace);
  const [deals, setDeals] = useState(initial.deals);
  const [error, setError] = useState(initial.error);
  function saveDeal(deal: Deal) {
    if (initial.error) return false;
    const next = deals.some((item) => item.id === deal.id)
      ? deals.map((item) => (item.id === deal.id ? deal : item))
      : [...deals, deal];
    try {
      saveWorkspace(next);
      setDeals(next);
      setError(null);
      return true;
    } catch {
      setError(
        "Could not save. Browser storage may be full or unavailable. Your edits are still here; try again.",
      );
      return false;
    }
  }
  return { deals, error, saveDeal };
}
