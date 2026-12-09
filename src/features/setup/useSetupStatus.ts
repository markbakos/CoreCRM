import { useCallback } from "react";
import { useLoad } from "../../shared/hooks/useLoad";
import { getSetupStatus } from "./api";

// Only asked while signed out, to decide between first-run setup and sign-in.
export function useSetupStatus(isEnabled: boolean) {
  const load = useCallback((signal: AbortSignal) => getSetupStatus(signal), []);
  return useLoad(load, { isEnabled }).state;
}
