import { useCallback } from "react";
import { useLoad } from "../../shared/hooks/useLoad";
import type { DealsApi } from "./api";
import type { Member, Pipeline, WorkspaceSettings } from "./model";

export type WorkspaceSetup = {
  settings: WorkspaceSettings;
  members: Member[];
  pipelines: Pipeline[];
};

// Loads the workspace's settings, members and pipelines together.
export function useWorkspaceSetup(api: DealsApi) {
  const load = useCallback(
    async (signal: AbortSignal): Promise<WorkspaceSetup> => {
      const [settings, members, pipelines] = await Promise.all([
        api.getSettings(signal),
        api.getMembers(signal),
        api.getPipelines(signal),
      ]);
      return { settings, members, pipelines };
    },
    [api],
  );
  const { state, reload } = useLoad(load);
  return { setup: state, reload };
}
