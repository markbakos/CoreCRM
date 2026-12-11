import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";
import { createJobWorker } from "../server/dist/jobs.js";
import {
  allowedEndpoint,
  loadVapidKeys,
  pushJobHandler,
} from "../server/dist/push.js";
import { notify } from "../server/dist/notifications.js";

// Push: keys, subscriptions, delivery, preferences and quiet hours. A fake sender stands in for the push services.
const fx = await startApiFixture("push");
try {
  const { admin, runtime, W, users, ok, refused, mailSecret, app } = fx;
  const sent = [];
  let gone = null;
  const sender = async (subscription, message) => {
    if (subscription.endpoint === gone)
      throw Object.assign(new Error("gone"), { statusCode: 410 });
    sent.push({ endpoint: subscription.endpoint, ...message });
  };
  const worker = createJobWorker({
    pool: runtime,
    handlers: { "push.send": pushJobHandler(runtime, sender) },
  });
  const key = (n) => `${"k".repeat(20)}${n}`;
  const subscribe = (endpoint, who = "member") =>
    ok(
      "POST",
      "/api/push/subscribe",
      { endpoint, keys: { p256dh: key(1), auth: key(2) } },
      who,
      204,
    );
  const tell = (extra = {}) =>
    notify(runtime, {
      workspaceId: W,
      userId: users.member,
      kind: "task_due",
      title: "Call Ann",
      body: "Due now",
      ...extra,
    });

  // Endpoints: only real push services.
  for (const good of [
    "https://fcm.googleapis.com/fcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/x",
  ])
    assert.ok(allowedEndpoint(good), good);
  for (const bad of [
    "http://push.example.com/x",
    "https://localhost/x",
    "https://127.0.0.1/x",
    "https://[::1]/x",
    "https://printer.local/x",
    "https://intranet/x",
    "https://user:pw@push.example.com/x",
    "https://push.example.com:8443/x",
    "javascript:alert(1)",
    "not a url",
  ])
    assert.ok(!allowedEndpoint(bad), bad);

  // Keys: made once, the same every time, the private half never stored in the clear.
  assert.equal(
    (await app.inject({ method: "GET", url: "/api/push/key" })).statusCode,
    401,
  );
  const first = await ok("GET", "/api/push/key", undefined, "member");
  assert.match(first.publicKey, /^[\w-]{87}$/);
  assert.deepEqual(await ok("GET", "/api/push/key", undefined, "owner"), first);
  const stored = (
    await admin.query(
      "select value from public.instance_settings where key = 'vapid'",
    )
  ).rows[0].value;
  const pair = await loadVapidKeys(runtime, mailSecret);
  assert.equal(pair.publicKey, first.publicKey);
  assert.ok(
    !JSON.stringify(stored).includes(pair.privateKey),
    "the private key is encrypted at rest",
  );
  await assert.rejects(
    loadVapidKeys(runtime, "another-secret-entirely-different"),
    "a different secret cannot read it",
  );

  // Subscribing.
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/push/subscribe",
        headers: { origin: "http://localhost:3000" },
        payload: {},
      })
    ).statusCode,
    401,
  );
  await refused(
    "POST",
    "/api/push/subscribe",
    { endpoint: "https://localhost/x", keys: { p256dh: key(1), auth: key(2) } },
    "member",
  );
  await refused(
    "POST",
    "/api/push/subscribe",
    {
      endpoint: "https://push.example.com/x",
      keys: { p256dh: "x", auth: "y" },
    },
    "member",
  );
  await refused(
    "POST",
    "/api/push/subscribe",
    {
      endpoint: "https://push.example.com/x",
      keys: { p256dh: key(1), auth: key(2) },
      extra: 1,
    },
    "member",
  );
  await subscribe("https://push.example.com/phone");
  await subscribe("https://push.example.com/phone");
  await subscribe("https://push.example.com/laptop");
  assert.equal(
    (
      await admin.query(
        "select count(*)::int as n from public.push_subscriptions where user_id = $1",
        [users.member],
      )
    ).rows[0].n,
    2,
  );
  // Another person signing in on the same device takes the subscription over.
  await subscribe("https://push.example.com/laptop", "owner");
  assert.equal(
    (
      await admin.query(
        "select user_id from public.push_subscriptions where endpoint = 'https://push.example.com/laptop'",
      )
    ).rows[0].user_id,
    users.owner,
  );
  await subscribe("https://push.example.com/laptop");

  // Delivery: to every device, by default for reminders, once per event.
  await tell({ dedupeKey: "e1" });
  await tell({ dedupeKey: "e1" });
  await worker.tick();
  assert.deepEqual(sent.map((m) => m.endpoint).sort(), [
    "https://push.example.com/laptop",
    "https://push.example.com/phone",
  ]);
  assert.deepEqual([sent[0].title, sent[0].body], ["Call Ann", "Due now"]);
  assert.match(sent[0].url, /^http/);

  // A device that is gone is forgotten; the others still get it.
  sent.length = 0;
  gone = "https://push.example.com/phone";
  await tell({ dedupeKey: "e2" });
  await worker.tick();
  assert.deepEqual(
    sent.map((m) => m.endpoint),
    ["https://push.example.com/laptop"],
  );
  assert.deepEqual(
    (
      await admin.query(
        "select endpoint from public.push_subscriptions where user_id = $1",
        [users.member],
      )
    ).rows.map((r) => r.endpoint),
    ["https://push.example.com/laptop"],
  );
  gone = null;

  // Choices: off per kind; people without devices cost nothing.
  sent.length = 0;
  const settings = await ok(
    "GET",
    "notification-settings",
    undefined,
    "member",
  );
  assert.deepEqual(
    settings.prefs.find((p) => p.kind === "task_due"),
    { kind: "task_due", inApp: true, email: true, push: true },
  );
  assert.equal(settings.prefs.find((p) => p.kind === "watched").push, false);
  await ok(
    "PUT",
    "notification-settings",
    { prefs: [{ kind: "task_due", inApp: true, email: true, push: false }] },
    "member",
  );
  await tell({ dedupeKey: "e3" });
  await worker.tick();
  assert.equal(sent.length, 0, "push is off for this kind");
  await ok(
    "PUT",
    "notification-settings",
    { prefs: [{ kind: "task_due", inApp: true, email: true }] },
    "member",
  );
  assert.equal(
    (await ok("GET", "notification-settings", undefined, "member")).prefs.find(
      (p) => p.kind === "task_due",
    ).push,
    false,
    "leaving push out keeps the choice",
  );
  await ok(
    "PUT",
    "notification-settings",
    { prefs: [{ kind: "task_due", inApp: true, email: true, push: true }] },
    "member",
  );
  const before = (
    await admin.query(
      "select count(*)::int as n from public.jobs where kind = 'push.send'",
    )
  ).rows[0].n;
  await notify(runtime, {
    workspaceId: W,
    userId: users.owner,
    kind: "task_due",
    title: "Owner thing",
    dedupeKey: "o1",
  });
  assert.equal(
    (
      await admin.query(
        "select count(*)::int as n from public.jobs where kind = 'push.send'",
      )
    ).rows[0].n,
    before,
    "no devices, no job",
  );
  await ok(
    "DELETE",
    "/api/push/subscribe",
    { endpoint: "https://push.example.com/laptop" },
    "owner",
    204,
  );
  assert.equal(
    (
      await admin.query(
        "select count(*)::int as n from public.push_subscriptions where user_id = $1",
        [users.member],
      )
    ).rows[0].n,
    1,
    "only the owner's own subscriptions can be removed by the owner",
  );

  // Quiet hours hold the push like they hold email.
  const hour = new Date().getUTCHours();
  const start = `${String((hour + 23) % 24).padStart(2, "0")}:00`;
  const end = `${String((hour + 2) % 24).padStart(2, "0")}:00`;
  await ok(
    "PUT",
    "notification-settings",
    { quietStart: start, quietEnd: end, timeZone: "UTC" },
    "member",
  );
  sent.length = 0;
  await tell({ dedupeKey: "e4" });
  await worker.tick();
  assert.equal(sent.length, 0, "held during quiet hours");
  assert.ok(
    (
      await admin.query(
        "select 1 from public.jobs where kind = 'push.send' and status = 'queued' and run_at > now() + interval '30 minutes'",
      )
    ).rowCount >= 1,
  );

  // A failing push service is retried, not lost.
  await ok(
    "PUT",
    "notification-settings",
    { quietStart: null, quietEnd: null },
    "member",
  );
  const failing = createJobWorker({
    pool: runtime,
    handlers: {
      "push.send": pushJobHandler(runtime, async () => {
        throw new Error("503");
      }),
    },
  });
  await admin.query("delete from public.jobs where kind = 'push.send'");
  await tell({ dedupeKey: "e5" });
  await failing.tick();
  assert.equal(
    (
      await admin.query(
        "select status, attempts from public.jobs where kind = 'push.send'",
      )
    ).rows[0].status,
    "queued",
    "waits to retry",
  );

  console.log(
    "Push passed: endpoint rules, one set of encrypted signing keys, subscriptions that move between people, delivery to every device once per event, forgotten gone devices, per-kind choices that survive omission, quiet-hour holds and retry.",
  );
} finally {
  await fx.close();
}
