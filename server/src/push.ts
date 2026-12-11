import { isIP } from "node:net";
import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import * as webpush from "web-push";
import { z } from "zod";
import type { Auth } from "./auth.js";
import { throttle } from "./database-guards.js";
import { ApiError } from "./http-errors.js";
import { enqueueJob, type JobHandler } from "./jobs.js";
import { decryptSecret, encryptSecret } from "./mail.js";

type Db = Pick<Pool, "query"> | Pick<PoolClient, "query">;

export type PushSubscription = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};
export type PushMessage = { title: string; body: string; url: string };
/** Sends one message to one device. Replaceable so tests can watch what would be sent. */
export type PushSender = (
  subscription: PushSubscription,
  message: PushMessage,
) => Promise<void>;

type Keys = { publicKey: string; privateKey: string };

/** This installation's signing keys, made on first use and kept encrypted, so every server sharing the database uses the same ones. */
export async function loadVapidKeys(pool: Pool, secret: string): Promise<Keys> {
  const read = async () =>
    (
      await pool.query<{ value: { publicKey: string; privateKey: string } }>(
        "select value from public.instance_settings where key = 'vapid'",
      )
    ).rows[0]?.value;
  let saved = await read();
  if (!saved) {
    const made = webpush.generateVAPIDKeys();
    await pool.query(
      "insert into public.instance_settings (key, value) values ('vapid', $1) on conflict do nothing",
      [
        JSON.stringify({
          publicKey: made.publicKey,
          privateKey: encryptSecret(made.privateKey, secret).toString("base64"),
        }),
      ],
    );
    saved = await read();
  }
  return {
    publicKey: saved!.publicKey,
    privateKey: decryptSecret(Buffer.from(saved!.privateKey, "base64"), secret),
  };
}

/** The real sender: encrypts the message for the device and posts it to the browser vendor's push service. */
export function webPushSender(
  pool: Pool,
  secret: string,
  origin: string,
): PushSender {
  return async (subscription, message) => {
    const keys = await loadVapidKeys(pool, secret);
    await webpush.sendNotification(subscription, JSON.stringify(message), {
      TTL: 3600,
      vapidDetails: {
        subject: origin.startsWith("https:")
          ? origin
          : "mailto:noreply@corecrm.invalid",
        publicKey: keys.publicKey,
        privateKey: keys.privateKey,
      },
    });
  };
}

/**
 * Only real push services are allowed as endpoints: the server will post to whatever address a signed-in person
 * gives it, so it must be https, a name rather than an address, and not a local one.
 * shortcut: the name is not resolved here, so a name that points at a private address still passes; resolve and check it if installations ever hold untrusted members.
 */
export function allowedEndpoint(endpoint: string) {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  return (
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    isIP(host.replace(/^\[|\]$/g, "")) === 0 &&
    host.includes(".") &&
    !/(^|\.)(localhost|local|internal|localdomain|lan|home\.arpa)$/.test(
      host,
    ) &&
    (url.port === "" || url.port === "443")
  );
}

/** Queues a push to a person's devices; "none" when they have not set one up. */
export async function queuePush(
  db: Db,
  workspaceId: string,
  userId: string,
  message: PushMessage,
  when: { runAt?: Date; dedupeKey?: string } = {},
) {
  const devices = await db.query(
    "select 1 from public.push_subscriptions where user_id = $1 limit 1",
    [userId],
  );
  if (!devices.rowCount) return "none" as const;
  const job = await enqueueJob(db, {
    kind: "push.send",
    workspaceId,
    payload: { userId, ...message },
    maxAttempts: 3,
    ...(when.runAt ? { runAt: when.runAt } : {}),
    ...(when.dedupeKey ? { dedupeKey: when.dedupeKey } : {}),
  });
  return job ? ("queued" as const) : ("duplicate" as const);
}

const messageSchema = z.object({
  userId: z.string(),
  title: z.string(),
  body: z.string(),
  url: z.string(),
});

/** The job that delivers a push to each of a person's devices, forgetting devices that no longer exist. */
export function pushJobHandler(pool: Pool, send: PushSender): JobHandler {
  return async (job) => {
    const { userId, ...message } = messageSchema.parse(job.payload);
    const devices = await pool.query<{
      id: string;
      endpoint: string;
      p256dh: string;
      auth: string;
    }>(
      "select id, endpoint, p256dh, auth from public.push_subscriptions where user_id = $1",
      [userId],
    );
    let failed = 0;
    for (const device of devices.rows) {
      try {
        await send(
          {
            endpoint: device.endpoint,
            keys: { p256dh: device.p256dh, auth: device.auth },
          },
          message,
        );
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        // The device was removed or the permission withdrawn: stop trying it.
        if (status === 404 || status === 410)
          await pool.query(
            "delete from public.push_subscriptions where id = $1",
            [device.id],
          );
        else failed += 1;
      }
    }
    if (failed && failed === devices.rowCount)
      throw new Error("The push service did not accept the message.");
  };
}

const subscribeBody = z.strictObject({
  endpoint: z.string().max(1000),
  keys: z.strictObject({
    p256dh: z.string().min(10).max(200),
    auth: z.string().min(10).max(100),
  }),
});

/** Which key the browser needs to subscribe, and where it hands the subscription. */
export function registerPushRoutes(
  app: FastifyInstance,
  auth: Auth,
  pool: Pool,
  secret: string,
) {
  const person = async (request: FastifyRequest) => {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(request.headers),
    });
    if (!session)
      throw new ApiError(401, "UNAUTHENTICATED", "Sign in to continue.");
    return session.user.id;
  };

  app.get("/api/push/key", async (request) => {
    await person(request);
    return { publicKey: (await loadVapidKeys(pool, secret)).publicKey };
  });

  app.post("/api/push/subscribe", async (request, reply) => {
    const userId = await person(request);
    await throttle(pool, `push:${userId}`, 60 * 60_000, 30);
    const input = subscribeBody.parse(request.body);
    if (!allowedEndpoint(input.endpoint))
      throw new ApiError(
        400,
        "VALIDATION",
        "This browser's push address is not allowed.",
      );
    const count = await pool.query<{ n: number }>(
      "select count(*)::int as n from public.push_subscriptions where user_id = $1",
      [userId],
    );
    if (count.rows[0]!.n >= 10)
      throw new ApiError(
        409,
        "CONFLICT",
        "This account already has 10 devices. Remove one first.",
      );
    // The same device subscribing again (or another person signing in on it) takes the subscription over.
    await pool.query(
      `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, $2, $3, $4)
       on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
      [userId, input.endpoint, input.keys.p256dh, input.keys.auth],
    );
    return reply.code(204).send();
  });

  app.delete("/api/push/subscribe", async (request, reply) => {
    const userId = await person(request);
    const { endpoint } = z
      .strictObject({ endpoint: z.string().max(1000) })
      .parse(request.body);
    await pool.query(
      "delete from public.push_subscriptions where user_id = $1 and endpoint = $2",
      [userId, endpoint],
    );
    return reply.code(204).send();
  });
}
