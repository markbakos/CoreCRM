import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { renderMail } from "./mail-templates.js";
import { ApiError } from "./http-errors.js";
import type { WorkspaceAccess } from "./roles.js";

type Db = Pick<Pool, "query"> | Pick<PoolClient, "query">;

export const notificationKinds = [
  "task_due",
  "task_assigned",
  "mentioned",
  "stalled_deal",
  "invitation_accepted",
  "watched",
] as const;
export type NotificationKind = (typeof notificationKinds)[number];
const kindSchema = z.enum(notificationKinds);

// Reminders and mentions are worth an email when email is on; the rest stay in the app unless someone opts in.
// Push only reaches devices the person has set up, so its default can be on.
const defaults: Record<
  NotificationKind,
  { inApp: boolean; email: boolean; push: boolean }
> = {
  task_due: { inApp: true, email: true, push: true },
  task_assigned: { inApp: true, email: false, push: true },
  mentioned: { inApp: true, email: true, push: true },
  stalled_deal: { inApp: true, email: false, push: false },
  invitation_accepted: { inApp: true, email: false, push: false },
  watched: { inApp: true, email: false, push: false },
};

// shortcut: one server process per installation, so live updates travel through memory; with several processes the client's polling picks changes up, upgrade to LISTEN/NOTIFY if that becomes common.
const listeners = new Map<string, Set<(kind: string) => void>>();
const bus = {
  emit(userId: string, kind: string) {
    for (const listener of listeners.get(userId) ?? []) listener(kind);
  },
  on(userId: string, listener: (kind: string) => void) {
    if (!listeners.has(userId)) listeners.set(userId, new Set());
    listeners.get(userId)!.add(listener);
  },
  off(userId: string, listener: (kind: string) => void) {
    listeners.get(userId)?.delete(listener);
  },
};

// shortcut: set once at start-up; a process serves one installation.
// Email is handed in rather than imported, so the browser-only edition (which has no mail) never loads the mail code.
type QueueEmail = (
  db: Db,
  workspaceId: string,
  kind: string,
  message: { to: string; subject: string; text: string; html?: string },
  when: { runAt?: Date; dedupeKey?: string },
) => Promise<unknown>;
type QueuePush = (
  db: Db,
  workspaceId: string,
  userId: string,
  message: { title: string; body: string; url: string },
  when: { runAt?: Date; dedupeKey?: string },
) => Promise<unknown>;
let context: {
  queueEmail: QueueEmail | undefined;
  queuePush?: QueuePush | undefined;
  origin: string;
} | null = null;
export function configureNotifications(next: {
  queueEmail: QueueEmail | undefined;
  queuePush?: QueuePush | undefined;
  origin: string;
}) {
  context = next;
}

type Settings = {
  quiet_start: string | null;
  quiet_end: string | null;
  time_zone: string | null;
};

/** When an email held for quiet hours may go out: the end of the window, or null when it is not quiet now. */
export function quietUntil(
  now: Date,
  timeZone: string,
  start: string | null,
  end: string | null,
) {
  if (!start || !end) return null;
  const minutes = (text: string) =>
    Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5));
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const at = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  const local = at("hour") * 60 + at("minute");
  const [from, to] = [minutes(start), minutes(end)];
  const quiet =
    from <= to ? local >= from && local < to : local >= from || local < to;
  if (!quiet) return null;
  // shortcut: counts minutes on the clock, so across a DST change the hold can be an hour off; harmless for a quiet-hours delay.
  return new Date(now.getTime() + ((to - local + 1440) % 1440) * 60_000);
}

export type NotifyInput = {
  workspaceId: string;
  userId: string;
  kind: NotificationKind;
  title: string;
  body?: string;
  subject?: { type: "company" | "contact" | "deal" | "task"; id: string };
  data?: Record<string, unknown>;
  /** The same key for the same person is recorded only once. */
  dedupeKey?: string;
};

/**
 * Tells a person something, as their preferences say: in the app, by email (held until quiet hours end),
 * both or neither. Returns the new notification's id, or null when nothing new was recorded.
 */
export async function notify(db: Db, input: NotifyInput, now = new Date()) {
  const prefRow = (
    await db.query<{ in_app: boolean; email: boolean; push: boolean }>(
      "select in_app, email, push from public.notification_prefs where workspace_id = $1 and user_id = $2 and kind = $3",
      [input.workspaceId, input.userId, input.kind],
    )
  ).rows[0];
  const wants = prefRow
    ? { inApp: prefRow.in_app, email: prefRow.email, push: prefRow.push }
    : defaults[input.kind];
  if (!wants.inApp && !wants.email && !wants.push) return null;

  let id: string | null = null;
  if (wants.inApp) {
    const inserted = await db.query<{ id: string }>(
      `insert into public.notifications (workspace_id, user_id, kind, subject_type, subject_id, title, body, data, dedupe_key)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing returning id`,
      [
        input.workspaceId,
        input.userId,
        input.kind,
        input.subject?.type ?? null,
        input.subject?.id ?? null,
        input.title.slice(0, 200),
        (input.body ?? "").slice(0, 1000),
        JSON.stringify(input.data ?? {}),
        input.dedupeKey ?? null,
      ],
    );
    id = inserted.rows[0]?.id ?? null;
    if (!id) return null;
    // Wait a moment so the person's open page refetches after this has committed.
    setTimeout(() => bus.emit(input.userId, input.kind), 300).unref();
  }

  if (wants.email)
    await emailPerson(
      db,
      {
        workspaceId: input.workspaceId,
        userId: input.userId,
        kind: `notification:${input.kind}`,
        title: input.title,
        paragraphs: input.body ? [input.body] : [],
        dedupeKey: input.dedupeKey,
      },
      now,
    );
  if (wants.push && context?.queuePush) {
    const quiet = (
      await db.query<{
        time_zone: string;
        quiet_start: string | null;
        quiet_end: string | null;
      }>(
        `select coalesce(s.time_zone, w.time_zone) as time_zone, s.quiet_start, s.quiet_end
         from public.workspaces w
         left join public.user_settings s on s.workspace_id = w.id and s.user_id = $2
         where w.id = $1`,
        [input.workspaceId, input.userId],
      )
    ).rows[0];
    const runAt = quiet
      ? quietUntil(now, quiet.time_zone, quiet.quiet_start, quiet.quiet_end)
      : null;
    await context.queuePush(
      db,
      input.workspaceId,
      input.userId,
      {
        title: input.title.slice(0, 100),
        body: (input.body ?? "").slice(0, 200),
        url: context.origin,
      },
      {
        ...(runAt ? { runAt } : {}),
        ...(input.dedupeKey
          ? { dedupeKey: `push:${input.userId}:${input.dedupeKey}` }
          : {}),
      },
    );
  }
  return id;
}

export type EmailPersonInput = {
  workspaceId: string;
  userId: string;
  kind: string;
  title: string;
  paragraphs: string[];
  dedupeKey?: string | undefined;
};

/** Emails one person when email is set up, held until their quiet hours end. Returns what queueMail did, or "off". */
export async function emailPerson(
  db: Db,
  input: EmailPersonInput,
  now = new Date(),
) {
  if (!context?.queueEmail) return "off" as const;
  const person = (
    await db.query<{
      email: string;
      time_zone: string;
      quiet_start: string | null;
      quiet_end: string | null;
    }>(
      `select u.email, coalesce(s.time_zone, w.time_zone) as time_zone, s.quiet_start, s.quiet_end
       from public.auth_users u
       join public.workspaces w on w.id = $1
       left join public.user_settings s on s.workspace_id = $1 and s.user_id = u.id
       where u.id = $2`,
      [input.workspaceId, input.userId],
    )
  ).rows[0];
  if (!person) return "off" as const;
  const runAt = quietUntil(
    now,
    person.time_zone,
    person.quiet_start,
    person.quiet_end,
  );
  return context.queueEmail(
    db,
    input.workspaceId,
    input.kind,
    {
      to: person.email,
      subject: input.title.slice(0, 200),
      ...renderMail({
        heading: input.title,
        paragraphs: input.paragraphs,
        button: { label: "Open CoreCRM", url: context.origin },
        footer:
          "You get this because of your notification settings in CoreCRM.",
      }),
    },
    {
      ...(runAt ? { runAt } : {}),
      ...(input.dedupeKey
        ? { dedupeKey: `mail:${input.userId}:${input.dedupeKey}` }
        : {}),
    },
  );
}

const idsBody = z.union([
  z.strictObject({ ids: z.array(z.uuid()).min(1).max(200) }),
  z.strictObject({ all: z.literal(true) }),
]);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const settingsBody = z.strictObject({
  prefs: z
    .array(
      z.strictObject({
        kind: kindSchema,
        inApp: z.boolean(),
        email: z.boolean(),
        push: z.boolean().optional(),
      }),
    )
    .max(20)
    .optional(),
  quietStart: time.nullable().optional(),
  quietEnd: time.nullable().optional(),
  digestEnabled: z.boolean().optional(),
  digestTime: time.optional(),
  timeZone: z.string().max(64).nullable().optional(),
});

/** Each person's own inbox and settings. `stream` adds live updates, which the browser-only edition does not have. */
export function registerNotificationRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
  { stream }: { stream: boolean },
) {
  const base = "/api/workspaces/:workspaceId";
  type P = { Params: { workspaceId: string } };

  app.get<P & { Querystring: { unread?: string } }>(
    `${base}/notifications`,
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        const unreadOnly = request.query.unread === "1";
        const items = await client.query(
          `select id, kind, subject_type as "subjectType", subject_id as "subjectId", title, body, data,
                created_at as "createdAt", read_at as "readAt"
         from public.notifications
         where workspace_id = $1 and user_id = $2 and (not $3 or read_at is null)
         order by created_at desc, id limit 50`,
          [request.params.workspaceId, member.userId, unreadOnly],
        );
        const unread = await client.query<{ n: number }>(
          "select count(*)::int as n from public.notifications where workspace_id = $1 and user_id = $2 and read_at is null",
          [request.params.workspaceId, member.userId],
        );
        return { items: items.rows, unread: unread.rows[0]!.n };
      }),
  );

  app.post<P>(`${base}/notifications/read`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const input = idsBody.parse(request.body);
      await client.query(
        `update public.notifications set read_at = statement_timestamp()
         where workspace_id = $1 and user_id = $2 and read_at is null and ($3::uuid[] is null or id = any($3))`,
        [
          request.params.workspaceId,
          member.userId,
          "ids" in input ? input.ids : null,
        ],
      );
      return { ok: true };
    }),
  );

  async function settings(
    client: Pick<PoolClient, "query">,
    workspaceId: string,
    userId: string,
  ) {
    const prefs = await client.query<{
      kind: string;
      in_app: boolean;
      email: boolean;
      push: boolean;
    }>(
      "select kind, in_app, email, push from public.notification_prefs where workspace_id = $1 and user_id = $2",
      [workspaceId, userId],
    );
    const saved = new Map(prefs.rows.map((row) => [row.kind, row]));
    const own = (
      await client.query<
        Settings & { digest_enabled: boolean; digest_time: string }
      >(
        `select quiet_start, quiet_end, digest_enabled, digest_time, time_zone from public.user_settings
         where workspace_id = $1 and user_id = $2`,
        [workspaceId, userId],
      )
    ).rows[0];
    return {
      prefs: notificationKinds.map((kind) => ({
        kind,
        inApp: saved.get(kind)?.in_app ?? defaults[kind].inApp,
        email: saved.get(kind)?.email ?? defaults[kind].email,
        push: saved.get(kind)?.push ?? defaults[kind].push,
      })),
      quietStart: own?.quiet_start?.slice(0, 5) ?? null,
      quietEnd: own?.quiet_end?.slice(0, 5) ?? null,
      digestEnabled: own?.digest_enabled ?? false,
      digestTime: own?.digest_time.slice(0, 5) ?? "08:00",
      timeZone: own?.time_zone ?? null,
    };
  }

  app.get<P>(`${base}/notification-settings`, async (request) =>
    access(request, request.params.workspaceId, (client, member) =>
      settings(client, request.params.workspaceId, member.userId),
    ),
  );

  app.put<P>(`${base}/notification-settings`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const input = settingsBody.parse(request.body);
      const workspaceId = request.params.workspaceId;
      if (input.timeZone) {
        try {
          new Intl.DateTimeFormat("en", { timeZone: input.timeZone });
        } catch {
          throw new ApiError(400, "VALIDATION", "Unknown time zone.");
        }
      }
      for (const pref of input.prefs ?? [])
        await client.query(
          `insert into public.notification_prefs (workspace_id, user_id, kind, in_app, email, push) values ($1, $2, $3, $4, $5, coalesce($6::boolean, $7::boolean))
           on conflict (workspace_id, user_id, kind) do update set in_app = excluded.in_app, email = excluded.email,
             push = coalesce($6::boolean, public.notification_prefs.push)`,
          [
            workspaceId,
            member.userId,
            pref.kind,
            pref.inApp,
            pref.email,
            pref.push ?? null,
            defaults[pref.kind].push,
          ],
        );
      const has = (key: keyof typeof input) => input[key] !== undefined;
      if (
        has("quietStart") !== has("quietEnd") ||
        (input.quietStart === null) !== (input.quietEnd === null)
      )
        throw new ApiError(
          400,
          "VALIDATION",
          "Set both quiet hours times, or clear both.",
        );
      if (
        has("quietStart") ||
        has("digestEnabled") ||
        has("digestTime") ||
        has("timeZone")
      )
        await client.query(
          `insert into public.user_settings (workspace_id, user_id, quiet_start, quiet_end, digest_enabled, digest_time, time_zone)
           values ($1, $2, $3, $4, coalesce($5, false), coalesce($6::time, '08:00'), $7)
           on conflict (workspace_id, user_id) do update set
             quiet_start = case when $8 then excluded.quiet_start else public.user_settings.quiet_start end,
             quiet_end = case when $8 then excluded.quiet_end else public.user_settings.quiet_end end,
             digest_enabled = case when $5::boolean is not null then $5 else public.user_settings.digest_enabled end,
             digest_time = case when $6::text is not null then $6::time else public.user_settings.digest_time end,
             time_zone = case when $9 then excluded.time_zone else public.user_settings.time_zone end`,
          [
            workspaceId,
            member.userId,
            input.quietStart ?? null,
            input.quietEnd ?? null,
            input.digestEnabled ?? null,
            input.digestTime ?? null,
            input.timeZone ?? null,
            has("quietStart"),
            has("timeZone"),
          ],
        );
      return settings(client, workspaceId, member.userId);
    }),
  );

  if (!stream) return;

  // Live updates carry no data, only that something arrived; the page refetches. A heartbeat keeps proxies from closing it.
  app.get<P>(`${base}/notifications/stream`, async (request, reply) => {
    const userId = await access(
      request,
      request.params.workspaceId,
      async (_client, member) => member.userId,
    );
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
      "x-content-type-options": "nosniff",
    });
    raw.write("retry: 15000\n\n");
    const send = (kind: string) =>
      raw.write(`event: notify\ndata: ${JSON.stringify({ kind })}\n\n`);
    bus.on(userId, send);
    const beat = setInterval(() => raw.write(": keep-alive\n\n"), 25_000);
    request.raw.on("close", () => {
      clearInterval(beat);
      bus.off(userId, send);
    });
  });
}

/** A person's display name, for sentences like "Sam assigned you a task". */
export async function nameOf(db: Db, userId: string) {
  const row = (
    await db.query<{ name: string }>(
      "select name from public.auth_users where id = $1",
      [userId],
    )
  ).rows[0];
  return row?.name ?? "Someone";
}
