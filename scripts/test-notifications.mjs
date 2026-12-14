import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";
import { startFakeSmtp } from "./fake-smtp.mjs";
import { createJobWorker } from "../server/dist/jobs.js";
import { mailJobHandler } from "../server/dist/mail.js";
import { notify } from "../server/dist/notifications.js";

// Inbox, preferences, quiet hours, live updates and who gets told about what.
const smtp = await startFakeSmtp();
const fx = await startApiFixture("notify");
try {
  const { admin, runtime, W, users, ok, refused, mailSecret } = fx;
  const send = (extra = {}) =>
    notify(runtime, {
      workspaceId: W,
      userId: users.member,
      kind: "task_due",
      title: "Call Ann",
      body: "Due now",
      ...extra,
    });
  const inbox = (who = "member", query = "") =>
    ok("GET", `notifications${query}`, undefined, who);

  // Each person has their own inbox, newest first, with an unread count.
  const first = await send({ dedupeKey: "k1" });
  assert.ok(first);
  assert.equal(
    await send({ dedupeKey: "k1" }),
    null,
    "the same event is recorded once",
  );
  await send({ title: "Second", dedupeKey: "k2" });
  let box = await inbox();
  assert.deepEqual(
    [box.unread, box.items.map((n) => n.title)],
    [2, ["Second", "Call Ann"]],
  );
  assert.deepEqual(
    (await inbox("owner")).items,
    [],
    "other people's inboxes are theirs",
  );
  await refused(
    "GET",
    `/api/workspaces/${W}/notifications`,
    undefined,
    "other",
    404,
  );

  // Reading: some, then the rest; others cannot mark yours.
  await ok("POST", "notifications/read", { ids: [first] }, "owner");
  assert.equal(
    (await inbox()).unread,
    2,
    "the owner cannot mark the member's notifications",
  );
  await ok("POST", "notifications/read", { ids: [first] }, "member");
  box = await inbox();
  assert.equal(box.unread, 1);
  assert.equal((await inbox("member", "?unread=1")).items.length, 1);
  await refused("POST", "notifications/read", { nonsense: true }, "member");
  await ok("POST", "notifications/read", { all: true }, "member");
  assert.equal((await inbox()).unread, 0);

  // Defaults, then choices: switching a kind off in the app means nothing is recorded.
  const defaults = await ok(
    "GET",
    "notification-settings",
    undefined,
    "member",
  );
  assert.deepEqual(
    defaults.prefs.find((p) => p.kind === "task_due"),
    { kind: "task_due", inApp: true, email: true, push: true },
  );
  assert.deepEqual(
    [defaults.quietStart, defaults.digestEnabled, defaults.digestTime],
    [null, false, "08:00"],
  );
  await ok(
    "PUT",
    "notification-settings",
    { prefs: [{ kind: "task_due", inApp: false, email: false }] },
    "member",
  );
  assert.equal(await send({ dedupeKey: "k3" }), null);
  await ok(
    "PUT",
    "notification-settings",
    { prefs: [{ kind: "task_due", inApp: true, email: true }] },
    "member",
  );

  // Settings are checked.
  await refused(
    "PUT",
    "notification-settings",
    { quietStart: "22:00" },
    "member",
  );
  await refused(
    "PUT",
    "notification-settings",
    { quietStart: "25:00", quietEnd: "07:00" },
    "member",
  );
  await refused(
    "PUT",
    "notification-settings",
    { timeZone: "Mars/Base" },
    "member",
  );
  await refused(
    "PUT",
    "notification-settings",
    { prefs: [{ kind: "nope", inApp: true, email: true }] },
    "member",
  );

  // Email: sent through the queue when email is on, held during quiet hours, once per event.
  await ok(
    "PUT",
    "mail",
    {
      host: "127.0.0.1",
      port: smtp.port,
      security: "none",
      username: smtp.user,
      password: smtp.pass,
      fromName: "",
      fromAddress: "crm@acme.test",
    },
    "owner",
  );
  const worker = createJobWorker({
    pool: runtime,
    handlers: {
      "mail.send": mailJobHandler(runtime, {
        secret: mailSecret,
        server: null,
      }),
    },
  });
  await send({ title: "Email me", dedupeKey: "m1" });
  await send({ title: "Email me", dedupeKey: "m1" });
  await worker.tick();
  assert.equal(smtp.messages.length, 1, "one email for one event");
  assert.deepEqual(smtp.messages[0].to, ["member@example.test"]);
  assert.match(smtp.messages[0].raw, /Subject: Email me/);

  smtp.messages.length = 0;
  const now = new Date();
  const hour = (d) => `${String(d.getUTCHours()).padStart(2, "0")}:00`;
  const start = hour(new Date(now.getTime() - 3_600_000));
  const end = hour(new Date(now.getTime() + 3_600_000 * 2));
  const saved = await ok(
    "PUT",
    "notification-settings",
    { quietStart: start, quietEnd: end, timeZone: "UTC" },
    "member",
  );
  assert.deepEqual(
    [saved.quietStart, saved.quietEnd, saved.timeZone],
    [start, end, "UTC"],
  );
  await send({ title: "Shh", dedupeKey: "q1" });
  assert.equal(
    (await inbox()).items[0].title,
    "Shh",
    "quiet hours do not hide it from the inbox",
  );
  await worker.tick();
  assert.equal(
    smtp.messages.length,
    0,
    "the email waits for quiet hours to end",
  );
  const held = (
    await admin.query(
      "select run_at from public.jobs where kind = 'mail.send' and status = 'queued'",
    )
  ).rows[0];
  assert.ok(
    held.run_at > new Date(now.getTime() + 3_600_000),
    "held until the window ends",
  );
  await ok(
    "PUT",
    "notification-settings",
    {
      quietStart: null,
      quietEnd: null,
      digestEnabled: true,
      digestTime: "07:30",
    },
    "member",
  );
  const digest = await ok("GET", "notification-settings", undefined, "member");
  assert.deepEqual(
    [digest.quietStart, digest.digestEnabled, digest.digestTime],
    [null, true, "07:30"],
  );

  // Assigning a task tells the assignee, but not when you assign yourself.
  const task = await ok(
    "POST",
    "tasks",
    {
      title: "Send the quote",
      assigneeId: users.member,
      dueOn: null,
      dueTime: null,
      companyId: null,
      contactId: null,
      dealId: null,
    },
    "owner",
    201,
  );
  assert.ok(
    (await inbox()).items.some(
      (n) => n.kind === "task_assigned" && n.body === "Send the quote",
    ),
  );
  const before = (await inbox("owner")).items.length;
  await ok(
    "POST",
    "tasks",
    {
      title: "Mine",
      assigneeId: users.owner,
      dueOn: null,
      dueTime: null,
      companyId: null,
      contactId: null,
      dealId: null,
    },
    "owner",
    201,
  );
  assert.equal((await inbox("owner")).items.length, before);
  await ok(
    "PATCH",
    `tasks/${task.id}`,
    {
      title: "Send the quote",
      assigneeId: users.owner,
      dueOn: null,
      dueTime: null,
      expectedVersion: task.version,
    },
    "member",
  );
  assert.ok(
    (await inbox("owner")).items.some((n) => n.kind === "task_assigned"),
    "reassigning notifies the new assignee",
  );

  // Accepting an invitation tells whoever sent it.
  const invited = await ok(
    "POST",
    "invitations",
    { email: "new@person.test", role: "member" },
    "owner",
    201,
  );
  const token = invited.link.split("#join=")[1];
  const joined = await fx.app.inject({
    method: "POST",
    url: "/api/invitations/accept",
    headers: { origin: "http://localhost:3000" },
    payload: { token, name: "Nina New", password: "a-long-password-123" },
  });
  assert.equal(joined.statusCode, 201, joined.body);
  assert.ok(
    (await inbox("owner")).items.some(
      (n) =>
        n.kind === "invitation_accepted" &&
        n.title === "Nina New joined the workspace",
    ),
  );

  // Live updates: a stream per person that says something arrived, nothing more.
  await fx.app.listen({ host: "127.0.0.1", port: 0 });
  const port = fx.app.server.address().port;
  const controller = new AbortController();
  const response = await fetch(
    `http://127.0.0.1:${port}/api/workspaces/${W}/notifications/stream`,
    { headers: { cookie: fx.cookies.member }, signal: controller.signal },
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/event-stream/);
  const noAccess = await fetch(
    `http://127.0.0.1:${port}/api/workspaces/${W}/notifications/stream`,
    { headers: { cookie: fx.cookies.other } },
  );
  assert.equal(noAccess.status, 404);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let seen = "";
  const reading = (async () => {
    while (!seen.includes("event: notify")) {
      const { value, done } = await reader.read();
      if (done) break;
      seen += decoder.decode(value);
    }
  })();
  await send({ title: "Live", dedupeKey: "live1" });
  await Promise.race([
    reading,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("no live update arrived")), 3000),
    ),
  ]);
  assert.match(seen, /event: notify\ndata: \{"kind":"task_due"\}/);
  assert.ok(!seen.includes("Live"), "no content in the stream");
  controller.abort();

  console.log(
    "Notifications integration passed: per-person inbox with unread counts, read marking, once-only events, preferences and settings checks, queued email held through quiet hours, task assignment and invitation notices, and a live stream with no content.",
  );
} finally {
  await fx.close();
  await smtp.close();
}
