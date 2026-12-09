import { useCallback, useEffect, useState } from "react";
import type { DealsApi } from "./api";
import type { Member, Pipeline, WorkspaceSettings } from "./model";

export type WorkspaceSetup = {
  settings: WorkspaceSettings;
  members: Member[];
  pipelines: Pipeline[];
};
export type Loadable<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; value: T };

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

// Loads the workspace's settings, members and pipelines together.
export function useWorkspaceSetup(api: DealsApi) {
  const [setup, setSetup] = useState<Loadable<WorkspaceSetup>>({
    status: "loading",
  });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api.getSettings(controller.signal),
      api.getMembers(controller.signal),
      api.getPipelines(controller.signal),
    ]).then(
      ([settings, members, pipelines]) => {
        if (!controller.signal.aborted)
          setSetup({
            status: "ready",
            value: { settings, members, pipelines },
          });
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setSetup({ status: "error", message: messageOf(error) });
      },
    );
    return () => controller.abort();
  }, [api, revision]);

  // Refreshes quietly when already loaded; retries show the loading state again.
  const reload = useCallback(() => {
    setSetup((current) =>
      current.status === "error" ? { status: "loading" } : current,
    );
    setRevision((value) => value + 1);
  }, []);
  return { setup, reload };
}
