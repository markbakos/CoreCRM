import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";

export const notificationKinds = [
  "task_due",
  "task_assigned",
  "mentioned",
  "stalled_deal",
  "invitation_accepted",
  "watched",
] as const;
export type NotificationKind = (typeof notificationKinds)[number];

const subjectType = z.enum(["company", "contact", "deal", "task"]);
const notificationSchema = z.object({
  id: z.uuid(),
  kind: z.string(),
  subjectType: subjectType.nullable(),
  subjectId: z.uuid().nullable(),
  title: z.string(),
  body: z.string(),
  createdAt: z.string(),
  readAt: z.string().nullable(),
});
export type AppNotification = z.infer<typeof notificationSchema>;

const feedSchema = z.object({
  items: z.array(notificationSchema),
  unread: z.number(),
});
export type Feed = z.infer<typeof feedSchema>;

const settingsSchema = z.object({
  prefs: z.array(
    z.object({
      kind: z.enum(notificationKinds),
      inApp: z.boolean(),
      email: z.boolean(),
      push: z.boolean(),
    }),
  ),
  quietStart: z.string().nullable(),
  quietEnd: z.string().nullable(),
  digestEnabled: z.boolean(),
  digestTime: z.string(),
  timeZone: z.string().nullable(),
});
export type NotificationSettings = z.infer<typeof settingsSchema>;

const base = (workspaceId: string) => `/api/workspaces/${workspaceId}`;

export const getFeed = (workspaceId: string, signal?: AbortSignal) =>
  apiRequest(`${base(workspaceId)}/notifications`, feedSchema, { signal });

export const markRead = (
  workspaceId: string,
  selection: { ids: string[] } | { all: true },
) =>
  apiRequest(
    `${base(workspaceId)}/notifications/read`,
    z.object({ ok: z.literal(true) }),
    { method: "POST", body: selection },
  );

export const getSettings = (workspaceId: string, signal?: AbortSignal) =>
  apiRequest(`${base(workspaceId)}/notification-settings`, settingsSchema, {
    signal,
  });

export const saveSettings = (
  workspaceId: string,
  input: Partial<Omit<NotificationSettings, "prefs">> & {
    prefs?: NotificationSettings["prefs"];
  },
) =>
  apiRequest(`${base(workspaceId)}/notification-settings`, settingsSchema, {
    method: "PUT",
    body: input,
    trustServerMessage: "validation",
  });

export const streamUrl = (workspaceId: string) =>
  `${base(workspaceId)}/notifications/stream`;

export const getPushKey = () =>
  apiRequest("/api/push/key", z.object({ publicKey: z.string() }));

export const sendSubscription = (subscription: PushSubscriptionJSON) =>
  apiRequest("/api/push/subscribe", z.undefined(), {
    method: "POST",
    body: subscription,
    trustServerMessage: "validation",
  });

export const removeSubscription = (endpoint: string) =>
  apiRequest("/api/push/subscribe", z.undefined(), {
    method: "DELETE",
    body: { endpoint },
  });
