import { useEffect, useState } from "react";
import { canNavigate } from "../shared/lib/navigationGuard";
export function useHashNavigation() {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const position = () =>
      typeof history.state?.corecrmPosition === "number"
        ? (history.state.corecrmPosition as number)
        : undefined;
    const mark = (value: number) =>
      history.replaceState({ ...history.state, corecrmPosition: value }, "");
    let currentPosition = position() ?? 0;
    let observed = currentPosition;
    let isRestoring = false;
    mark(currentPosition);
    function handleNavigation() {
      const marked = position();
      const next = marked ?? observed + 1;
      if (marked === undefined) mark(next);
      if (next === observed) return;
      observed = next;
      if (isRestoring) {
        isRestoring = false;
        return;
      }
      if (!canNavigate()) {
        isRestoring = true;
        history.go(currentPosition - next);
        return;
      }
      currentPosition = next;
      setHash(location.hash);
    }
    window.addEventListener("popstate", handleNavigation);
    window.addEventListener("hashchange", handleNavigation);
    return () => {
      window.removeEventListener("popstate", handleNavigation);
      window.removeEventListener("hashchange", handleNavigation);
    };
  }, []);
  return {
    hash,
    replaceHash: (next: string) => {
      history.replaceState(history.state, "", next);
      setHash(location.hash);
    },
  };
}
