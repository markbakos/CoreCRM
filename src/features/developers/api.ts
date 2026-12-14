import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";

const keySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  prefix: z.string(),
  scopes: z.array(z.string()),
  roleCeiling: z.enum(["admin", "member"]),
  createdAt: z.string(),
  expiresAt: z.string().nullable(),
  lastUsedAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  rateLimitPerMin: z.number(),
  approvalMode: z.boolean(),
  createdByName: z.string(),
});
export type ApiKey = z.infer<typeof keySchema>;
const createdKeySchema = keySchema.extend({ key: z.string() });
export type CreatedApiKey = z.infer<typeof createdKeySchema>;

export type NewApiKey = {
  name: string;
  scopes: string[];
  roleCeiling: "admin" | "member";
  /** null: the key never expires. */
  expiresInDays: number | null;
  /** Changes the key asks for wait for a person to approve them. */
  approvalMode: boolean;
};

const keys = (workspaceId: string) => `/api/workspaces/${workspaceId}/api-keys`;

export const listApiKeys = (workspaceId: string, signal?: AbortSignal) =>
  apiRequest(keys(workspaceId), z.object({ items: z.array(keySchema) }), {
    signal,
  }).then((value) => value.items);

export const createApiKey = (workspaceId: string, input: NewApiKey) =>
  apiRequest(keys(workspaceId), createdKeySchema, {
    method: "POST",
    body: input,
    trustServerMessage: true,
  });

export const revokeApiKey = (workspaceId: string, keyId: string) =>
  apiRequest(`${keys(workspaceId)}/${keyId}`, z.undefined(), {
    method: "DELETE",
  });

const webhookSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  url: z.string(),
  events: z.array(z.string()),
  active: z.boolean(),
  disabledReason: z.string().nullable(),
  consecutiveFailures: z.number(),
  createdAt: z.string(),
});
export type Webhook = z.infer<typeof webhookSchema>;
const createdWebhookSchema = webhookSchema.extend({ secret: z.string() });
export type CreatedWebhook = z.infer<typeof createdWebhookSchema>;

const deliverySchema = z.object({
  id: z.uuid(),
  kind: z.string(),
  status: z.enum(["pending", "success", "failed", "cancelled"]),
  attempts: z.number(),
  responseStatus: z.number().nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
  deliveredAt: z.string().nullable(),
});
export type WebhookDelivery = z.infer<typeof deliverySchema>;

const hooks = (workspaceId: string) =>
  `/api/workspaces/${workspaceId}/webhooks`;

export const listWebhooks = (workspaceId: string, signal?: AbortSignal) =>
  apiRequest(hooks(workspaceId), z.object({ items: z.array(webhookSchema) }), {
    signal,
  }).then((value) => value.items);

export const listWebhookEvents = (workspaceId: string, signal?: AbortSignal) =>
  apiRequest(
    `${hooks(workspaceId)}/events`,
    z.object({
      items: z.array(z.object({ id: z.string(), label: z.string() })),
    }),
    { signal },
  ).then((value) => value.items);

export const createWebhook = (
  workspaceId: string,
  input: { name: string; url: string; events: string[] },
) =>
  apiRequest(hooks(workspaceId), createdWebhookSchema, {
    method: "POST",
    body: input,
    trustServerMessage: "validation",
  });

export const setWebhookActive = (
  workspaceId: string,
  webhookId: string,
  active: boolean,
) =>
  apiRequest(`${hooks(workspaceId)}/${webhookId}`, webhookSchema, {
    method: "PATCH",
    body: { active },
  });

export const deleteWebhook = (workspaceId: string, webhookId: string) =>
  apiRequest(`${hooks(workspaceId)}/${webhookId}`, z.undefined(), {
    method: "DELETE",
  });

export const listDeliveries = (
  workspaceId: string,
  webhookId: string,
  signal?: AbortSignal,
) =>
  apiRequest(
    `${hooks(workspaceId)}/${webhookId}/deliveries`,
    z.object({ items: z.array(deliverySchema) }),
    { signal },
  ).then((value) => value.items);

export const sendTestEvent = (workspaceId: string, webhookId: string) =>
  apiRequest(
    `${hooks(workspaceId)}/${webhookId}/test`,
    z.object({ deliveryId: z.uuid() }),
    { method: "POST" },
  );

export const replayDelivery = (
  workspaceId: string,
  webhookId: string,
  deliveryId: string,
) =>
  apiRequest(
    `${hooks(workspaceId)}/${webhookId}/deliveries/${deliveryId}/replay`,
    z.object({ queued: z.boolean() }),
    { method: "POST" },
  );
