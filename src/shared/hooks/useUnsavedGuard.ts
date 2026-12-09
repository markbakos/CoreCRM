import { useEffect } from "react";
import { guardNavigation } from "../lib/navigationGuard";

// Warns before a reload, tab close or in-app navigation would lose a draft,
// and blocks leaving entirely while a save is in flight.
export function useUnsavedGuard(isDirty: boolean, isBusy = false) {
  useEffect(() => {
    if (!isDirty && !isBusy) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warn);
    const removeGuard = guardNavigation(
      () => !isBusy && window.confirm("Discard unsaved changes?"),
    );
    return () => {
      window.removeEventListener("beforeunload", warn);
      removeGuard();
    };
  }, [isDirty, isBusy]);
}
