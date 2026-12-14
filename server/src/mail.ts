import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { recordAudit } from "./audit.js";
import type { FastifyInstance } from "fastify";
import nodemailer from "nodemailer";
import type { Pool } from "pg";
import { z } from "zod";
import { ApiError } from "./http-errors.js";
import { enqueueJob, type JobHandler } from "./jobs.js";
import { requireAdmin, type WorkspaceAccess } from "./roles.js";

export type MailSecurity = "none" | "starttls" | "tls";
export type MailConfig = {
  host: string;
  port: number;
  security: MailSecurity;
  username: string | null;
  password: string | null;
  fromName: string | null;
  fromAddress: string;
};
type ServerMail = MailConfig;
type Message = { to: string; subject: string; text: string; html?: string };

/** Email is off unless SMTP_URL (and a sender) are set, or a workspace saves its own settings. */
export function readServerMail(env: NodeJS.ProcessEnv): ServerMail | null {
  const url = env.SMTP_URL?.trim();
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(
      "SMTP_URL must look like smtp://user:password@host:587 (or smtps:// for port 465).",
    );
  }
  if (parsed.protocol !== "smtp:" && parsed.protocol !== "smtps:")
    throw new Error("SMTP_URL must start with smtp:// or smtps://.");
  const tls = parsed.protocol === "smtps:";
  const from = parseSender(env.MAIL_FROM ?? "");
  if (!from)
    throw new Error(
      'Set MAIL_FROM to the sender, such as crm@example.com or "CoreCRM <crm@example.com>".',
    );
  const port = parsed.port ? Number(parsed.port) : tls ? 465 : 587;
  return {
    host: parsed.hostname,
    port,
    // Port 25 is usually a relay inside a network; other plain ports upgrade with STARTTLS.
    security: tls ? "tls" : port === 25 ? "none" : "starttls",
    username: parsed.username ? decodeURIComponent(parsed.username) : null,
    password: parsed.password ? decodeURIComponent(parsed.password) : null,
    fromName: from.name,
    fromAddress: from.address,
  };
}

function parseSender(text: string) {
  const match =
    /^\s*(?:"?([^"<]*?)"?\s*)?<([^<>\s]+@[^<>\s]+)>\s*$|^\s*([^<>\s]+@[^<>\s]+)\s*$/.exec(
      text,
    );
  if (!match) return null;
  return { name: match[1]?.trim() || null, address: (match[2] ?? match[3])! };
}

// The saved SMTP password is encrypted with a key derived from AUTH_SECRET, so a copy of the database alone does not reveal it.
const keyFor = (secret: string) =>
  Buffer.from(hkdfSync("sha256", secret, "", "corecrm-mail-v1", 32));
export function encryptSecret(plain: string, secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(secret), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}
export function decryptSecret(data: Buffer, secret: string) {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    keyFor(secret),
    data.subarray(0, 12),
  );
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([
    decipher.update(data.subarray(28)),
    decipher.final(),
  ]).toString("utf8");
}

type SettingsRow = {
  host: string;
  port: number;
  security: MailSecurity;
  username: string | null;
  password_enc: Buffer | null;
  from_name: string | null;
  from_address: string;
  last_test_at: Date | null;
  last_test_ok: boolean | null;
  last_test_error: string | null;
};
const settingsColumns =
  "host, port, security, username, password_enc, from_name, from_address, last_test_at, last_test_ok, last_test_error";

// Changing AUTH_SECRET makes saved passwords unreadable; say so instead of failing mysteriously.
function readPassword(data: Buffer, secret: string) {
  try {
    return decryptSecret(data, secret);
  } catch {
    throw new ApiError(
      409,
      "CONFLICT",
      "The saved email password can no longer be read, because AUTH_SECRET changed. Enter it again.",
    );
  }
}

type Db = Pick<Pool, "query">;
async function savedSettings(db: Db, workspaceId: string) {
  return (
    await db.query<SettingsRow>(
      `select ${settingsColumns} from public.mail_settings where workspace_id = $1`,
      [workspaceId],
    )
  ).rows[0];
}

export type MailOptions = { secret: string; server: ServerMail | null };
type Options = MailOptions;

/** The settings a workspace sends with: its own if saved, otherwise the server's, otherwise none. */
export async function loadMailConfig(
  db: Db,
  workspaceId: string,
  { secret, server }: Options,
) {
  const row = await savedSettings(db, workspaceId);
  if (!row)
    return server ? { config: server, source: "server" as const } : null;
  const config: MailConfig = {
    host: row.host,
    port: row.port,
    security: row.security,
    username: row.username,
    password: row.password_enc ? readPassword(row.password_enc, secret) : null,
    fromName: row.from_name,
    fromAddress: row.from_address,
  };
  return { config, source: "workspace" as const };
}

export function explainMailError(
  error: unknown,
  config: Pick<MailConfig, "host" | "port">,
) {
  const raw = error as { code?: string; message?: string };
  // The client wraps connection failures; the real cause is named in its message.
  const cause = /ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT/.exec(
    raw?.message ?? "",
  )?.[0];
  const code = cause === "EAI_AGAIN" ? "ENOTFOUND" : (cause ?? raw?.code);
  const where = `${config.host}:${config.port}`;
  switch (code) {
    case "EAUTH":
      return "The mail server refused the username or password. Check them, and whether your provider needs an app password.";
    case "ENOTFOUND":
    case "EDNS":
      return `Could not find ${config.host}. Check the server name.`;
    case "ECONNREFUSED":
      return `Could not connect to ${where}. Check the port, and that your host allows outgoing mail on it.`;
    case "ETIMEDOUT":
    case "ECONNECTION":
    case "ESOCKET":
      return `The connection to ${where} timed out or was closed. Check the port and the security setting (port 465 needs SSL/TLS, 587 needs STARTTLS).`;
    case "ETLS":
      return "The secure connection could not be set up. Try the other security option for this port.";
    case "EENVELOPE":
    case "EMESSAGE":
      return "The mail server refused the sender or the recipient address.";
    default:
      return "The message could not be sent. Check the settings and try again.";
  }
}

function transportFor(config: MailConfig) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.security === "tls",
    requireTLS: config.security === "starttls",
    ignoreTLS: config.security === "none",
    auth: config.username
      ? { user: config.username, pass: config.password ?? "" }
      : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

async function deliver(config: MailConfig, message: Message) {
  await transportFor(config).sendMail({
    from: config.fromName
      ? { name: config.fromName, address: config.fromAddress }
      : config.fromAddress,
    ...message,
  });
}

const hourlyLimit = 100;

/**
 * Queues an email to be sent in the background and returns what happened: "queued", "off" (no email is set up, so show the link instead), "limited" (the hourly cap was reached) or "duplicate" (the same dedupe key was already queued).
 * Pass a transaction client to queue it together with the change that needs it.
 */
export async function queueMail(
  db: Db,
  workspaceId: string,
  kind: string,
  message: Message,
  { server }: Pick<Options, "server">,
  /** `runAt` holds the email until then; `dedupeKey` makes repeating the same request a no-op. */
  when: { runAt?: Date; dedupeKey?: string } = {},
) {
  if (!(await savedSettings(db, workspaceId)) && !server) return "off" as const;
  const recent = await db.query<{ n: number }>(
    `select count(*)::int as n from public.mail_log where workspace_id = $1 and kind <> 'test'
       and status in ('queued', 'sent') and created_at > statement_timestamp() - interval '1 hour'`,
    [workspaceId],
  );
  const subject = message.subject.slice(0, 200);
  const limited = recent.rows[0]!.n >= hourlyLimit;
  const log = await db.query<{ id: string }>(
    `insert into public.mail_log (workspace_id, to_address, kind, subject, status, error)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [
      workspaceId,
      message.to,
      kind,
      subject,
      limited ? "suppressed" : "queued",
      limited ? `More than ${hourlyLimit} emails in an hour.` : null,
    ],
  );
  if (limited) return "limited" as const;
  const job = await enqueueJob(db, {
    kind: "mail.send",
    workspaceId,
    payload: { logId: log.rows[0]!.id, ...message },
    ...(when.runAt ? { runAt: when.runAt } : {}),
    ...(when.dedupeKey ? { dedupeKey: when.dedupeKey } : {}),
  });
  if (!job) {
    await db.query("delete from public.mail_log where id = $1", [
      log.rows[0]!.id,
    ]);
    return "duplicate" as const;
  }
  return "queued" as const;
}

const messageSchema = z.object({
  logId: z.uuid(),
  to: z.string(),
  subject: z.string(),
  text: z.string(),
  html: z.string().optional(),
});

/** The job that sends a queued email, retrying on failure and keeping the log up to date. */
export function mailJobHandler(pool: Pool, options: Options): JobHandler {
  return async (job) => {
    const { logId, ...message } = messageSchema.parse(job.payload);
    const found = job.workspaceId
      ? await loadMailConfig(pool, job.workspaceId, options)
      : null;
    const finish = (status: string, error: string | null) =>
      pool.query(
        "update public.mail_log set status = $2, error = $3, updated_at = statement_timestamp() where id = $1",
        [logId, status, error],
      );
    if (!found)
      return void (await finish("failed", "Email is no longer set up."));
    try {
      await deliver(found.config, message);
      await finish("sent", null);
    } catch (error) {
      const reason = explainMailError(error, found.config);
      await finish(
        job.attempt >= job.maxAttempts ? "failed" : "queued",
        reason,
      );
      throw new Error(reason);
    }
  };
}

const settingsBody = z.strictObject({
  host: z
    .string()
    .trim()
    .min(1)
    .max(253)
    .regex(
      /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/,
      "Enter a server name such as smtp.example.com.",
    ),
  port: z.number().int().min(1).max(65535),
  security: z.enum(["none", "starttls", "tls"]),
  username: z.string().trim().max(254).default(""),
  // Left out, the saved password stays; an empty string removes it.
  password: z.string().max(500).optional(),
  fromName: z.string().trim().max(100).default(""),
  fromAddress: z
    .string()
    .trim()
    .max(254)
    .regex(
      /^[^<>\s@]+@[^<>\s@]+\.[^<>\s@]+$/,
      "Enter the sender as name@example.com.",
    ),
});
const testBody = z.strictObject({ to: z.email().max(254).optional() });

const lastTest = (row: SettingsRow | undefined) =>
  row?.last_test_at
    ? {
        at: row.last_test_at,
        ok: row.last_test_ok === true,
        error: row.last_test_error,
      }
    : null;
const shown = (
  c: Pick<
    MailConfig,
    "host" | "port" | "security" | "username" | "fromName" | "fromAddress"
  >,
  hasPassword: boolean,
) => ({
  host: c.host,
  port: c.port,
  security: c.security,
  username: c.username ?? "",
  hasPassword,
  fromName: c.fromName ?? "",
  fromAddress: c.fromAddress,
});

/** Owners and admins set up, test and review email. Nothing here ever returns a password. */
export function registerMailRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
  options: Options,
) {
  const base = "/api/workspaces/:workspaceId/mail";
  type P = { workspaceId: string };

  async function status(db: Db, workspaceId: string) {
    const row = await savedSettings(db, workspaceId);
    if (row)
      return {
        enabled: true,
        source: "workspace",
        settings: shown(
          {
            host: row.host,
            port: row.port,
            security: row.security,
            username: row.username,
            fromName: row.from_name,
            fromAddress: row.from_address,
          },
          !!row.password_enc,
        ),
        lastTest: lastTest(row),
      };
    if (options.server)
      return {
        enabled: true,
        source: "server",
        settings: shown(options.server, !!options.server.password),
        lastTest: null,
      };
    return { enabled: false, source: null, settings: null, lastTest: null };
  }

  app.get<{ Params: P }>(base, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      requireAdmin(member);
      return status(client, request.params.workspaceId);
    }),
  );

  app.put<{ Params: P }>(base, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      requireAdmin(member);
      const input = settingsBody.parse(request.body);
      const workspaceId = request.params.workspaceId;
      const current = await savedSettings(client, workspaceId);
      // A new server or login needs the password typed again, so saved credentials cannot be sent somewhere new.
      const moved =
        !!current &&
        (current.host.toLowerCase() !== input.host.toLowerCase() ||
          (current.username ?? "") !== input.username);
      if (moved && input.password === undefined && current.password_enc)
        throw new ApiError(
          400,
          "VALIDATION",
          "Enter the password again when you change the server or the username.",
        );
      const passwordEnc =
        input.password === undefined
          ? (current?.password_enc ?? null)
          : input.password === ""
            ? null
            : encryptSecret(input.password, options.secret);
      await client.query(
        `insert into public.mail_settings (workspace_id, host, port, security, username, password_enc, from_name, from_address)
         values ($1, $2, $3, $4, nullif($5, ''), $6, nullif($7, ''), $8)
         on conflict (workspace_id) do update set host = excluded.host, port = excluded.port, security = excluded.security,
           username = excluded.username, password_enc = excluded.password_enc, from_name = excluded.from_name,
           from_address = excluded.from_address, last_test_at = null, last_test_ok = null, last_test_error = null,
           version = public.mail_settings.version + 1, updated_at = statement_timestamp()`,
        [
          workspaceId,
          input.host,
          input.port,
          input.security,
          input.username,
          passwordEnc,
          input.fromName,
          input.fromAddress,
        ],
      );
      await recordAudit(
        client,
        workspaceId,
        member.userId,
        "mail.settings_changed",
        input.host,
        { passwordChanged: input.password !== undefined },
      );
      return status(client, workspaceId);
    }),
  );

  // Removing the workspace's own settings falls back to the server's, if it has any.
  app.delete<{ Params: P }>(base, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      requireAdmin(member);
      await client.query(
        "delete from public.mail_settings where workspace_id = $1",
        [request.params.workspaceId],
      );
      await recordAudit(
        client,
        request.params.workspaceId,
        member.userId,
        "mail.settings_removed",
      );
      return status(client, request.params.workspaceId);
    }),
  );

  app.post<{ Params: P }>(`${base}/test`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      requireAdmin(member);
      const { to } = testBody.parse(request.body ?? {});
      const workspaceId = request.params.workspaceId;
      const found = await loadMailConfig(client, workspaceId, options);
      if (!found)
        throw new ApiError(409, "CONFLICT", "Email is not set up yet.");
      const recent = await client.query<{ n: number }>(
        `select count(*)::int as n from public.mail_log where workspace_id = $1 and kind = 'test'
           and created_at > statement_timestamp() - interval '1 hour'`,
        [workspaceId],
      );
      if (recent.rows[0]!.n >= 20)
        throw new ApiError(
          429,
          "RATE_LIMITED",
          "Too many test emails. Try again later.",
        );
      const address =
        to ??
        (
          await client.query<{ email: string }>(
            `select email from public.auth_users where id = $1`,
            [member.userId],
          )
        ).rows[0]!.email;
      let error: string | null = null;
      try {
        await deliver(found.config, {
          to: address,
          subject: "CoreCRM test email",
          text: "This is a test from CoreCRM. If you can read it, email is set up correctly.",
        });
      } catch (failure) {
        error = explainMailError(failure, found.config);
      }
      await client.query(
        `insert into public.mail_log (workspace_id, to_address, kind, subject, status, error)
         values ($1, $2, 'test', 'CoreCRM test email', $3, $4)`,
        [workspaceId, address, error ? "failed" : "sent", error],
      );
      if (found.source === "workspace")
        await client.query(
          "update public.mail_settings set last_test_at = statement_timestamp(), last_test_ok = $2, last_test_error = $3 where workspace_id = $1",
          [workspaceId, !error, error],
        );
      return { ok: !error, to: address, error };
    }),
  );

  app.get<{ Params: P }>(`${base}/log`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      requireAdmin(member);
      const result = await client.query(
        `select id, to_address as "toAddress", kind, subject, status, error, created_at as "createdAt"
         from public.mail_log where workspace_id = $1 order by created_at desc, id limit 50`,
        [request.params.workspaceId],
      );
      return { items: result.rows };
    }),
  );
}

/** Queues an email to a person using the first of their workspaces that has email set up. Returns whether it was queued. */
export async function queueMailForUser(
  pool: Pool,
  userId: string,
  kind: string,
  message: Message,
  options: Pick<Options, "server">,
) {
  const spaces = await pool.query<{ workspace_id: string }>(
    "select workspace_id from public.workspace_members where user_id = $1 order by workspace_id",
    [userId],
  );
  for (const { workspace_id } of spaces.rows)
    if (
      (await queueMail(pool, workspace_id, kind, message, options)) === "queued"
    )
      return true;
  return false;
}

/** Whether any email is set up, so the sign-in page knows to offer "Forgot password?". Reveals nothing else. */
export function registerEmailStatusRoute(
  app: FastifyInstance,
  pool: Pool,
  options: Pick<Options, "server">,
) {
  app.get("/api/email-status", async () => ({
    enabled:
      !!options.server ||
      (await pool.query("select 1 from public.mail_settings limit 1"))
        .rowCount! > 0,
  }));
}
