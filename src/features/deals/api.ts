import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";
import {
  dealSchema,
  memberSchema,
  pipelineSchema,
  settingsSchema,
  type Deal,
  type DealMove,
  type Member,
  type Pipeline,
  type WorkspaceSettings,
} from "./model";

export type DealFields = {
  title: string;
  companyId: string | null;
  contactId: string | null;
  ownerId: string | null;
  amountMinor: number | null;
  currency: string;
  expectedCloseOn: string | null;
  closeReason: string | null;
  notes: string;
  /** Values of custom fields; leave out to keep what is stored. */
  custom?: Record<string, unknown>;
};
type NewDeal = DealFields & { stageId: string; requestId: string };
type DealUpdate = DealFields & {
  archivedAt: string | null;
  expectedVersion: number;
};
export type StageDraft = {
  id?: string;
  name: string;
  kind: "open" | "won" | "lost";
};
export type DealFilters = {
  q: string;
  ownerId: string;
  archived: "exclude" | "include";
};
type DealList = { items: Deal[]; truncated: boolean };

// The screens depend on this interface, not on HTTP, so another storage
// implementation (for example browser storage) can supply the same operations.
export interface DealsApi {
  getSettings(signal?: AbortSignal): Promise<WorkspaceSettings>;
  updateSettings(input: {
    name: string;
    defaultCurrency: string;
    timeZone?: string;
    closeReasons?: string[];
  }): Promise<WorkspaceSettings>;
  getMembers(signal?: AbortSignal): Promise<Member[]>;
  getPipelines(signal?: AbortSignal): Promise<Pipeline[]>;
  createPipeline(name: string): Promise<Pipeline>;
  updatePipeline(
    id: string,
    input: {
      name: string;
      archivedAt: string | null;
      /** Left out, the setting stays as it is. */
      stalledAfterDays?: number | null;
      stages: StageDraft[];
      expectedVersion: number;
    },
  ): Promise<Pipeline>;
  getDeals(
    pipelineId: string,
    filters: DealFilters,
    signal?: AbortSignal,
  ): Promise<DealList>;
  createDeal(input: NewDeal): Promise<Deal>;
  updateDeal(id: string, input: DealUpdate): Promise<Deal>;
  moveDeal(id: string, move: Omit<DealMove, "id">): Promise<Deal>;
  getDeal(id: string, signal?: AbortSignal): Promise<Deal>;
}

export function createServerDealsApi(workspaceId: string): DealsApi {
  const base = `/api/workspaces/${workspaceId}`;
  const items = <T>(schema: z.ZodType<T>) =>
    z.object({ items: z.array(schema) }).transform((value) => value.items);
  return {
    getSettings: (signal) =>
      apiRequest(`${base}/settings`, settingsSchema, { signal }),
    updateSettings: (body) =>
      apiRequest(`${base}/settings`, settingsSchema, { method: "PATCH", body }),
    getMembers: (signal) =>
      apiRequest(`${base}/members`, items(memberSchema), { signal }),
    getPipelines: (signal) =>
      apiRequest(`${base}/pipelines`, items(pipelineSchema), { signal }),
    createPipeline: (name) =>
      apiRequest(`${base}/pipelines`, pipelineSchema, {
        trustServerMessage: true,
        method: "POST",
        body: { name },
      }),
    updatePipeline: (id, body) =>
      apiRequest(`${base}/pipelines/${id}`, pipelineSchema, {
        trustServerMessage: true,
        method: "PUT",
        body,
      }),
    getDeals: (pipelineId, filters, signal) => {
      const query = new URLSearchParams({
        pipelineId,
        archived: filters.archived,
        ...(filters.q ? { q: filters.q } : {}),
        ...(filters.ownerId ? { ownerId: filters.ownerId } : {}),
      });
      return apiRequest(
        `${base}/deals?${query}`,
        z.object({
          items: z.array(dealSchema),
          truncated: z.boolean(),
        }),
        { signal },
      );
    },
    createDeal: (body) =>
      apiRequest(`${base}/deals`, dealSchema, { method: "POST", body }),
    updateDeal: (id, body) =>
      apiRequest(`${base}/deals/${id}`, dealSchema, { method: "PATCH", body }),
    moveDeal: (id, body) =>
      apiRequest(`${base}/deals/${id}/move`, dealSchema, {
        method: "POST",
        body,
      }),
    getDeal: (id, signal) =>
      apiRequest(`${base}/deals/${id}`, dealSchema, { signal }),
  };
}
