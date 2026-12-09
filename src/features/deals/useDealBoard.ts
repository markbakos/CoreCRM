import { useCallback, useEffect, useRef, useState } from "react";
import { useDebouncedValue } from "../../shared/hooks/useDebouncedValue";
import type { DealFilters, DealsApi } from "./api";
import {
  moveDealInList,
  type Deal,
  type DealMove,
  type Member,
  type Pipeline,
  type WorkspaceSettings,
} from "./model";

export type BoardSetup = {
  settings: WorkspaceSettings;
  members: Member[];
  pipelines: Pipeline[];
};
export type BoardNotice = { kind: "info" | "error"; text: string };
type Loadable<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; value: T };

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

export function useDealBoard(api: DealsApi) {
  const [setup, setSetup] = useState<Loadable<BoardSetup>>({
    status: "loading",
  });
  const [setupRevision, setSetupRevision] = useState(0);
  const [pipelineId, setPipelineId] = useState<string | null>(null);
  const [filters, setFilters] = useState<DealFilters>({
    q: "",
    ownerId: "",
    archived: "exclude",
  });
  const search = useDebouncedValue(filters.q);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [dealsState, setDealsState] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [dealsError, setDealsError] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [dealsRevision, setDealsRevision] = useState(0);
  const [notice, setNotice] = useState<BoardNotice | null>(null);
  const dealsRef = useRef<Deal[]>([]);
  const queue = useRef<Promise<void>>(Promise.resolve());

  const commit = useCallback((next: Deal[]) => {
    dealsRef.current = next;
    setDeals(next);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setSetup({ status: "loading" });
    Promise.all([
      api.getSettings(controller.signal),
      api.getMembers(controller.signal),
      api.getPipelines(controller.signal),
    ]).then(
      ([settings, members, pipelines]) => {
        if (controller.signal.aborted) return;
        setSetup({ status: "ready", value: { settings, members, pipelines } });
        setPipelineId(
          (current) =>
            pipelines.find((item) => item.id === current)?.id ??
            pipelines[0]?.id ??
            null,
        );
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setSetup({ status: "error", message: messageOf(error) });
      },
    );
    return () => controller.abort();
  }, [api, setupRevision]);

  useEffect(() => {
    if (!pipelineId) return;
    const controller = new AbortController();
    // Keep the board visible while refreshing; only retries leave the error state.
    setDealsState((state) => (state === "error" ? "loading" : state));
    api
      .getDeals(
        pipelineId,
        { q: search, ownerId: filters.ownerId, archived: filters.archived },
        controller.signal,
      )
      .then(
        (result) => {
          if (controller.signal.aborted) return;
          commit(result.items);
          setTruncated(result.truncated);
          setDealsState("ready");
        },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          setDealsError(messageOf(error));
          setDealsState("error");
        },
      );
    return () => controller.abort();
  }, [
    api,
    pipelineId,
    search,
    filters.ownerId,
    filters.archived,
    dealsRevision,
    commit,
  ]);

  const selectPipeline = useCallback(
    (id: string) => {
      commit([]);
      setDealsState("loading");
      setPipelineId(id);
    },
    [commit],
  );
  const reloadDeals = useCallback(
    () => setDealsRevision((value) => value + 1),
    [],
  );
  const reloadSetup = useCallback(
    () => setSetupRevision((value) => value + 1),
    [],
  );

  // Applies the move immediately, then confirms it on the server in order.
  function moveDeal(move: DealMove, stageName: string) {
    const next = moveDealInList(dealsRef.current, move);
    if (!next) return false;
    const title =
      dealsRef.current.find((deal) => deal.id === move.id)?.title ?? "Deal";
    commit(next);
    queue.current = queue.current.then(async () => {
      try {
        const saved = await api.moveDeal(move.id, {
          stageId: move.stageId,
          beforeId: move.beforeId,
        });
        commit(
          dealsRef.current.map((deal) =>
            deal.id === saved.id
              ? { ...deal, version: saved.version, stageId: saved.stageId }
              : deal,
          ),
        );
        setNotice({ kind: "info", text: `${title} moved to ${stageName}.` });
      } catch (error) {
        setNotice({
          kind: "error",
          text: `Move not saved: ${messageOf(error)} The board was refreshed.`,
        });
        reloadDeals();
      }
    });
    return true;
  }

  // Keeps the visible board in step with a saved create or edit.
  function applySaved(saved: Deal) {
    const current = dealsRef.current;
    const matches =
      saved.pipelineId === pipelineId &&
      (filters.archived === "include" || !saved.archivedAt);
    const without = current.filter((deal) => deal.id !== saved.id);
    commit(matches ? [...without, saved].sort(byPosition) : without);
    reloadDeals();
  }

  return {
    setup,
    pipelineId,
    selectPipeline,
    filters,
    setFilters,
    deals,
    dealsState,
    dealsError,
    truncated,
    notice,
    setNotice,
    moveDeal,
    applySaved,
    reloadDeals,
    reloadSetup,
  };
}

function byPosition(a: Deal, b: Deal) {
  return a.position - b.position;
}
