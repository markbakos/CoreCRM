import { useCallback, useEffect, useState } from "react";

export type Loadable<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; value: T };

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

/**
 * Loads a value when `load` changes and on `reload`. `load` must be stable
 * (memoize it); an obsolete response is ignored. A reload keeps showing the
 * current value and only a retry after a failure goes back to loading.
 */
export function useLoad<T>(
  load: (signal: AbortSignal) => Promise<T>,
  { isEnabled = true }: { isEnabled?: boolean } = {},
) {
  // Remember which loader produced the state, so a new loader never shows the old one's data.
  const [result, setResult] = useState<{
    source: typeof load;
    state: Loadable<T>;
  }>({ source: load, state: { status: "loading" } });
  const state: Loadable<T> =
    result.source === load ? result.state : { status: "loading" };
  const setState = (
    update: Loadable<T> | ((current: Loadable<T>) => Loadable<T>),
  ) =>
    setResult((previous) => ({
      source: load,
      state:
        typeof update === "function"
          ? update(
              previous.source === load ? previous.state : { status: "loading" },
            )
          : update,
    }));
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!isEnabled) return;
    const controller = new AbortController();
    setState((current) =>
      current.status === "error" ? { status: "loading" } : current,
    );
    load(controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setState({ status: "ready", value });
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setState({ status: "error", message: messageOf(error) });
      },
    );
    return () => controller.abort();
  }, [load, isEnabled, revision]);

  const reload = useCallback(() => setRevision((value) => value + 1), []);
  return { state, reload };
}
