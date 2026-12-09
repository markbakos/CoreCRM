import { useCallback, useState } from "react";

// Only the person's choice to hide a panel is stored, in this browser.
export function useDismissed(key: string) {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  const dismiss = useCallback(() => {
    setDismissed(true);
    try {
      localStorage.setItem(key, "1");
    } catch {
      // Hiding for this visit is enough when storage is unavailable.
    }
  }, [key]);
  return { dismissed, dismiss };
}
