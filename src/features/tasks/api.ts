import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";
import {
  memberSchema,
  taskSchema,
  type RecordRef,
  type Task,
  type TaskFields,
  type TaskMember,
} from "./model";

export type TaskFilters = {
  assignee?: "me" | "none" | string;
  status: "open" | "done" | "all";
  record?: RecordRef;
};
export type TaskList = { items: Task[]; truncated: boolean };

export interface TasksApi {
  list(filters: TaskFilters, signal?: AbortSignal): Promise<TaskList>;
  create(
    fields: TaskFields,
    record: RecordRef | null,
    requestId: string,
  ): Promise<Task>;
  update(
    id: string,
    fields: TaskFields,
    expectedVersion: number,
  ): Promise<Task>;
  complete(id: string): Promise<Task>;
  reopen(id: string): Promise<Task>;
  archive(id: string): Promise<void>;
  snooze(id: string, until: Date): Promise<Task>;
  getMembers(signal?: AbortSignal): Promise<TaskMember[]>;
}

const recordKey = {
  company: "companyId",
  contact: "contactId",
  deal: "dealId",
} as const;

export function createServerTasksApi(workspaceId: string): TasksApi {
  const base = `/api/workspaces/${workspaceId}`;
  const options = { trustServerMessage: true } as const;
  return {
    list: (filters, signal) => {
      const query = new URLSearchParams({ status: filters.status });
      if (filters.assignee) query.set("assignee", filters.assignee);
      if (filters.record)
        query.set(recordKey[filters.record.type], filters.record.id);
      return apiRequest(
        `${base}/tasks?${query}`,
        z.object({ items: z.array(taskSchema), truncated: z.boolean() }),
        { signal },
      );
    },
    create: (fields, record, requestId) =>
      apiRequest(`${base}/tasks`, taskSchema, {
        ...options,
        method: "POST",
        body: {
          ...fields,
          ...(record ? { [recordKey[record.type]]: record.id } : {}),
          requestId,
        },
      }),
    update: (id, fields, expectedVersion) =>
      apiRequest(`${base}/tasks/${id}`, taskSchema, {
        ...options,
        method: "PATCH",
        body: { ...fields, expectedVersion },
      }),
    complete: (id) =>
      apiRequest(`${base}/tasks/${id}/complete`, taskSchema, {
        method: "POST",
      }),
    reopen: (id) =>
      apiRequest(`${base}/tasks/${id}/reopen`, taskSchema, { method: "POST" }),
    snooze: (id, until) =>
      apiRequest(`${base}/tasks/${id}/snooze`, taskSchema, {
        ...options,
        method: "POST",
        body: { until: until.toISOString() },
      }),
    archive: async (id) => {
      await fetch(`${base}/tasks/${id}`, {
        method: "DELETE",
        credentials: "same-origin",
      }).then((response) => {
        if (!response.ok) throw new Error("Could not remove the task.");
      });
    },
    getMembers: (signal) =>
      apiRequest(
        `${base}/members`,
        z.object({ items: z.array(memberSchema) }),
        { signal },
      ).then((value) => value.items),
  };
}
