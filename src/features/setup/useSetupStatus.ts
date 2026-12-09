import { useEffect, useState } from "react";
import { getSetupStatus, type SetupStatus } from "./api";

export type SetupState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; value: SetupStatus };

// Only asked while signed out, to decide between first-run setup and sign-in.
export function useSetupStatus(enabled: boolean) {
  const [state, setState] = useState<SetupState>({ status: "loading" });
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setState({ status: "loading" });
    getSetupStatus(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setState({ status: "ready", value });
      },
      () => {
        if (!controller.signal.aborted) setState({ status: "error" });
      },
    );
    return () => controller.abort();
  }, [enabled]);
  return state;
}
