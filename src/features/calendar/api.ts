import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";

const taskSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  dueOn: z.string(),
  dueTime: z.string().nullable(),
  completedAt: z.string().nullable(),
  assigneeId: z.string().nullable(),
  assigneeName: z.string().nullable(),
  version: z.number(),
});
const dealSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  expectedCloseOn: z.string(),
});
const rangeSchema = z.object({
  tasks: z.array(taskSchema),
  deals: z.array(dealSchema),
});
export type CalendarTask = z.infer<typeof taskSchema>;
export type CalendarDeal = z.infer<typeof dealSchema>;
export type CalendarRange = z.infer<typeof rangeSchema>;

const base = (workspaceId: string) => `/api/workspaces/${workspaceId}`;

export const getRange = (
  workspaceId: string,
  from: string,
  to: string,
  who: "me" | "all",
  signal?: AbortSignal,
) =>
  apiRequest(
    `${base(workspaceId)}/calendar?${new URLSearchParams({ from, to, who })}`,
    rangeSchema,
    { signal },
  );

const anyTask = z.object({ id: z.uuid() });
export const completeTask = (workspaceId: string, taskId: string) =>
  apiRequest(`${base(workspaceId)}/tasks/${taskId}/complete`, anyTask, {
    method: "POST",
  });

export const rescheduleTask = (
  workspaceId: string,
  task: CalendarTask,
  dueOn: string,
) =>
  apiRequest(`${base(workspaceId)}/tasks/${task.id}/reschedule`, anyTask, {
    method: "POST",
    body: { dueOn, dueTime: task.dueTime, expectedVersion: task.version },
  });

const feedSchema = z.object({ enabled: z.boolean() });
const linkSchema = z.object({ enabled: z.literal(true), url: z.string() });
export const getFeed = (workspaceId: string, signal?: AbortSignal) =>
  apiRequest(`${base(workspaceId)}/calendar-feed`, feedSchema, { signal });
export const createFeedLink = (workspaceId: string) =>
  apiRequest(`${base(workspaceId)}/calendar-feed`, linkSchema, {
    method: "POST",
  });
export const removeFeedLink = (workspaceId: string) =>
  apiRequest(`${base(workspaceId)}/calendar-feed`, z.undefined(), {
    method: "DELETE",
  });
