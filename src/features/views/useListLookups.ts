import { useCallback } from "react";
import { useLoad } from "../../shared/hooks/useLoad";
import {
  getDefaultCurrency,
  getFields,
  getMemberRefs,
  getTags,
  type CustomField,
  type Entity,
  type MemberRef,
} from "../fields";
import {
  getQueryFields,
  getViews,
  type QueryField,
  type SavedView,
} from "./api";

export type ListLookups = {
  /** Active custom fields in the order admins set. */
  fields: CustomField[];
  queryFields: QueryField[];
  members: MemberRef[];
  tags: { id: string; name: string; color: string }[];
  views: SavedView[];
  defaultCurrency: string;
};

/** Everything a list needs besides its rows: fields, who and which tags exist, and saved views. */
export function useListLookups(workspaceId: string, entity: Entity) {
  const load = useCallback(
    async (signal: AbortSignal): Promise<ListLookups> => {
      const [fields, queryFields, members, tags, views, defaultCurrency] =
        await Promise.all([
          getFields(workspaceId, { entity }, signal),
          getQueryFields(workspaceId, entity, signal),
          getMemberRefs(workspaceId, signal),
          getTags(workspaceId, signal),
          getViews(workspaceId, entity, signal),
          getDefaultCurrency(workspaceId, signal),
        ]);
      return { fields, queryFields, members, tags, views, defaultCurrency };
    },
    [workspaceId, entity],
  );
  return useLoad(load);
}
