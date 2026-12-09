import { useEffect, useState } from "react";
export type CursorPage<T> = {
  items: T[];
  total: number;
  nextCursor: string | null;
};
type PageState<T> = {
  key: string;
  after: string | null;
  data: CursorPage<T> | null;
  error: Error | null;
  isLoading: boolean;
};
export function useCursorPage<T>(
  key: string,
  load: (after: string | null, signal: AbortSignal) => Promise<CursorPage<T>>,
) {
  const [history, setHistory] = useState<{
    key: string;
    cursors: (string | null)[];
  }>({ key, cursors: [null] });
  const cursors = history.key === key ? history.cursors : [null];
  const after = cursors.at(-1) ?? null;
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<PageState<T>>({
    key,
    after,
    data: null,
    error: null,
    isLoading: true,
  });
  useEffect(() => {
    const controller = new AbortController();
    setState({ key, after, data: null, error: null, isLoading: true });
    void load(after, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted)
          setState({ key, after, data, error: null, isLoading: false });
      },
      (error) => {
        if (!controller.signal.aborted)
          setState({
            key,
            after,
            data: null,
            error:
              error instanceof Error
                ? error
                : new Error("Could not load records."),
            isLoading: false,
          });
      },
    );
    return () => controller.abort();
  }, [key, after, load, revision]);
  const current =
    state.key === key && state.after === after
      ? state
      : { key, after, data: null, error: null, isLoading: true };
  return {
    ...current,
    page: cursors.length,
    canPrevious: cursors.length > 1,
    previous: () => setHistory({ key, cursors: cursors.slice(0, -1) }),
    next: () => {
      if (current.data?.nextCursor)
        setHistory({ key, cursors: [...cursors, current.data.nextCursor] });
    },
    refresh: () => setRevision((value) => value + 1),
    reset: () => {
      setHistory({ key, cursors: [null] });
      setRevision((value) => value + 1);
    },
  };
}
