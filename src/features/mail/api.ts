import { z } from "zod";
import { apiRequest } from "../../shared/lib/apiRequest";

const security = z.enum(["none", "starttls", "tls"]);
export type MailSecurity = z.infer<typeof security>;

const statusSchema = z.object({
  enabled: z.boolean(),
  /** Whose settings are used: this workspace's own, or the server's (SMTP_URL). */
  source: z.enum(["workspace", "server"]).nullable(),
  settings: z
    .object({
      host: z.string(),
      port: z.number(),
      security,
      username: z.string(),
      hasPassword: z.boolean(),
      fromName: z.string(),
      fromAddress: z.string(),
    })
    .nullable(),
  lastTest: z
    .object({ at: z.string(), ok: z.boolean(), error: z.string().nullable() })
    .nullable(),
});
export type MailStatus = z.infer<typeof statusSchema>;

export type MailInput = {
  host: string;
  port: number;
  security: MailSecurity;
  username: string;
  /** Left out keeps the saved password. */
  password?: string;
  fromName: string;
  fromAddress: string;
};

const logSchema = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      toAddress: z.string(),
      kind: z.string(),
      subject: z.string(),
      status: z.enum(["queued", "sent", "failed", "suppressed"]),
      error: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
});
export type MailLogEntry = z.infer<typeof logSchema>["items"][number];

const base = (workspaceId: string) => `/api/workspaces/${workspaceId}/mail`;

export const getMailStatus = (workspaceId: string, signal?: AbortSignal) =>
  apiRequest(base(workspaceId), statusSchema, { signal });

export const getMailLog = (workspaceId: string, signal?: AbortSignal) =>
  apiRequest(`${base(workspaceId)}/log`, logSchema, { signal }).then(
    (value) => value.items,
  );

export const saveMailSettings = (workspaceId: string, input: MailInput) =>
  apiRequest(base(workspaceId), statusSchema, {
    method: "PUT",
    body: input,
    trustServerMessage: true,
  });

export const removeMailSettings = (workspaceId: string) =>
  apiRequest(base(workspaceId), statusSchema, { method: "DELETE" });

export const sendTestEmail = (workspaceId: string, to?: string) =>
  apiRequest(
    `${base(workspaceId)}/test`,
    z.object({ ok: z.boolean(), to: z.string(), error: z.string().nullable() }),
    { method: "POST", body: to ? { to } : {}, trustServerMessage: true },
  );
