import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";
import { startFakeSmtp } from "./fake-smtp.mjs";
import { createJobWorker } from "../server/dist/jobs.js";
import {
  decryptSecret,
  mailJobHandler,
  queueMail,
} from "../server/dist/mail.js";

// Email is optional: off by default, set up per workspace or for the whole server, tested, queued and logged.
const smtp = await startFakeSmtp();
const server = {
  host: "127.0.0.1",
  port: smtp.port,
  security: "none",
  username: smtp.user,
  password: smtp.pass,
  fromName: "Server CRM",
  fromAddress: "server@example.test",
};
const fx = await startApiFixture("mail");
const fxServer = await startApiFixture("mailsrv", { serverMail: server });
try {
  const { admin, runtime, W, ok, refused, mailSecret } = fx;
  const body = (extra = {}) => ({
    host: "127.0.0.1",
    port: smtp.port,
    security: "none",
    username: smtp.user,
    password: smtp.pass,
    fromName: "Acme CRM",
    fromAddress: "crm@acme.test",
    ...extra,
  });

  // Off by default: nothing is sent, and the page says so.
  assert.deepEqual(await ok("GET", "mail"), {
    enabled: false,
    source: null,
    settings: null,
    lastTest: null,
  });
  await refused("POST", "mail/test", {}, "owner", 409);
  await refused("GET", "mail", undefined, "member", 403);
  await refused("PUT", "mail", body(), "member", 403);
  await refused("GET", `/api/workspaces/${W}/mail`, undefined, "other", 404);
  const off = await queueMail(
    runtime,
    W,
    "invitation",
    { to: "x@y.test", subject: "s", text: "t" },
    { server: null },
  );
  assert.equal(off, "off");

  // Saving checks the input; the password is stored encrypted and never returned.
  await refused("PUT", "mail", body({ host: "bad host!" }));
  await refused("PUT", "mail", body({ port: 70000 }));
  await refused("PUT", "mail", body({ fromAddress: "nope" }));
  await refused("PUT", "mail", { ...body(), extra: 1 });
  const saved = await ok("PUT", "mail", body());
  assert.equal(saved.source, "workspace");
  assert.equal(saved.settings.hasPassword, true);
  assert.ok(
    !JSON.stringify(saved).includes(smtp.pass),
    "password not returned",
  );
  assert.ok(!JSON.stringify(await ok("GET", "mail")).includes(smtp.pass));
  const stored = (
    await admin.query("select password_enc from public.mail_settings")
  ).rows[0].password_enc;
  assert.ok(
    !stored.includes(Buffer.from(smtp.pass)),
    "password is not stored in the clear",
  );
  assert.equal(decryptSecret(stored, mailSecret), smtp.pass);

  // A test email arrives at the signed-in person's address, and the result is remembered.
  const sent = await ok("POST", "mail/test", {});
  assert.deepEqual(
    [sent.ok, sent.to, sent.error],
    [true, "a@example.test", null],
  );
  assert.equal(smtp.messages.length, 1);
  assert.deepEqual(smtp.messages[0].to, ["a@example.test"]);
  assert.match(smtp.messages[0].raw, /Subject: CoreCRM test email/);
  assert.match(smtp.messages[0].raw, /Acme CRM/);
  assert.equal((await ok("GET", "mail")).lastTest.ok, true);
  await refused("POST", "mail/test", { to: "not an email" });

  // Problems come back as advice, not stack traces.
  const wrong = await ok("PUT", "mail", body({ password: "wrong" }));
  assert.equal(wrong.lastTest, null, "changed settings clear the last test");
  const refusedLogin = await ok("POST", "mail/test", {});
  assert.equal(refusedLogin.ok, false);
  assert.match(refusedLogin.error, /username or password/);
  assert.ok(!refusedLogin.error.includes("wrong"));
  assert.equal((await ok("GET", "mail")).lastTest.ok, false);
  await ok("PUT", "mail", body({ port: 1 }));
  assert.match(
    (await ok("POST", "mail/test", {})).error,
    /Could not connect to 127\.0\.0\.1:1/,
  );

  // Pointing saved credentials at a new server needs the password typed again.
  await ok("PUT", "mail", body());
  await refused("PUT", "mail", {
    ...body({ host: "localhost" }),
    password: undefined,
  });
  await ok("PUT", "mail", {
    ...body({ fromName: "Renamed" }),
    password: undefined,
  });
  assert.equal(
    (await ok("POST", "mail/test", {})).ok,
    true,
    "kept password still works",
  );
  await ok("PUT", "mail", body({ host: "localhost" }));

  // Queued mail goes out through the job worker and is logged.
  await ok("PUT", "mail", body());
  smtp.messages.length = 0;
  const queued = await queueMail(
    runtime,
    W,
    "invitation",
    { to: "new@person.test", subject: "Join us", text: "Hello" },
    { server: null },
  );
  assert.equal(queued, "queued");
  assert.equal((await ok("GET", "mail/log")).items[0].status, "queued");
  const worker = createJobWorker({
    pool: runtime,
    handlers: {
      "mail.send": mailJobHandler(runtime, {
        secret: mailSecret,
        server: null,
      }),
    },
  });
  await worker.tick();
  assert.equal(smtp.messages.length, 1);
  assert.deepEqual(smtp.messages[0].to, ["new@person.test"]);
  const log = (await ok("GET", "mail/log")).items;
  assert.deepEqual(
    [log[0].kind, log[0].status, log[0].error],
    ["invitation", "sent", null],
  );
  assert.ok(!JSON.stringify(log).includes(smtp.pass));

  // A failing send stays queued with the reason, then fails for good after the last try.
  await ok("PUT", "mail", body({ password: "wrong" }));
  await queueMail(
    runtime,
    W,
    "reminder",
    { to: "late@person.test", subject: "Due", text: "Soon" },
    { server: null },
  );
  await worker.tick();
  let latest = (await ok("GET", "mail/log")).items[0];
  assert.deepEqual(
    [latest.status, /username or password/.test(latest.error)],
    ["queued", true],
  );
  await admin.query(
    "update public.jobs set attempts = max_attempts - 1, run_at = now() where kind = 'mail.send' and status = 'queued'",
  );
  await worker.tick();
  latest = (await ok("GET", "mail/log")).items[0];
  assert.equal(latest.status, "failed");

  // At most 100 queued emails an hour per workspace.
  await admin.query(
    `insert into public.mail_log (workspace_id, to_address, kind, subject, status)
     select $1, 'a@b.test', 'bulk', 's', 'sent' from generate_series(1, 100)`,
    [W],
  );
  assert.equal(
    await queueMail(
      runtime,
      W,
      "bulk",
      { to: "z@z.test", subject: "s", text: "t" },
      { server: null },
    ),
    "limited",
  );
  assert.equal((await ok("GET", "mail/log")).items[0].status, "suppressed");

  // Invitations are emailed when email is on, and the link is still returned.
  await admin.query("delete from public.mail_log where kind = 'bulk'");
  await ok("PUT", "mail", body());
  smtp.messages.length = 0;
  const invited = await ok(
    "POST",
    "invitations",
    { email: "guest@person.test", role: "member" },
    "owner",
    201,
  );
  assert.equal(invited.emailed, "queued");
  assert.match(invited.link, /#join=/);
  await worker.tick();
  assert.equal(smtp.messages.length, 1);
  assert.deepEqual(smtp.messages[0].to, ["guest@person.test"]);
  assert.ok(
    smtp.messages[0].raw.includes("Workspace A"),
    "names the workspace",
  );
  assert.ok(smtp.messages[0].raw.includes("#join="), "carries the link");
  assert.ok(!smtp.messages[0].raw.includes(smtp.pass));

  // Password reset: the same answer for known and unknown addresses, an email for the known one, a single-use link.
  smtp.messages.length = 0;
  const origin = { origin: "http://localhost:3000" };
  const askReset = (email) =>
    fx.app.inject({
      method: "POST",
      url: "/api/password-reset/request",
      headers: origin,
      payload: { email },
    });
  const known = await askReset("member@example.test");
  const unknown = await askReset("nobody@example.test");
  assert.equal(known.statusCode, 204, known.body);
  assert.equal(unknown.statusCode, 204, unknown.body);
  assert.equal(known.body, unknown.body, "no hint whether the account exists");
  await worker.tick();
  assert.equal(smtp.messages.length, 1);
  assert.deepEqual(smtp.messages[0].to, ["member@example.test"]);
  const token = /#reset=([A-Za-z0-9_-]{43})/.exec(
    smtp.messages[0].raw.replaceAll("=\r\n", "").replaceAll("=3D", "="),
  )?.[1];
  assert.ok(token, "the email carries a reset link");
  assert.equal(
    (
      await admin.query(
        "select count(*)::int as n from public.password_resets where token_hash = $1",
        [token],
      )
    ).rows[0].n,
    0,
    "only a hash is stored",
  );
  const reset = (t, password) =>
    fx.app.inject({
      method: "POST",
      url: "/api/password-reset/complete",
      headers: origin,
      payload: { token: t, password },
    });
  assert.equal((await reset(token, "short")).statusCode, 400);
  assert.equal(
    (await reset("x".repeat(43), "a-new-long-password-1")).statusCode,
    400,
    "unknown token",
  );
  const done = await reset(token, "a-new-long-password-1");
  assert.equal(done.statusCode, 204, done.body);
  assert.equal(
    (await reset(token, "another-long-password-2")).statusCode,
    400,
    "the link works once",
  );
  const signIn = (password) =>
    fx.app.inject({
      method: "POST",
      url: "/api/auth/sign-in/email",
      headers: origin,
      payload: { email: "member@example.test", password },
    });
  assert.equal((await signIn("a-new-long-password-1")).statusCode, 200);
  assert.notEqual((await signIn("a-different-password-9")).statusCode, 200);
  // Every other session was ended by the reset.
  assert.equal(
    (
      await fx.app.inject({
        method: "GET",
        url: "/api/session",
        headers: { cookie: fx.cookies?.member ?? "" },
      })
    ).statusCode,
    401,
  );

  // Asking too often for one address is refused, and an expired link no longer works.
  await admin.query(
    "update public.password_resets set expires_at = now() - interval '1 minute'",
  );
  const stale = await askReset("member@example.test");
  assert.equal(stale.statusCode, 204);
  assert.equal((await askReset("member@example.test")).statusCode, 204);
  assert.equal(
    (await askReset("member@example.test")).statusCode,
    429,
    "capped per address",
  );

  // The sign-in page can ask whether email is on, learning nothing else.
  assert.deepEqual(
    (await fx.app.inject({ method: "GET", url: "/api/email-status" })).json(),
    { enabled: true },
  );

  // Removing the workspace's settings turns it off again.
  assert.equal((await ok("DELETE", "mail")).enabled, false);

  // Set up for the whole server (SMTP_URL): works with no saved settings, and a workspace can still override it.
  const s = fxServer;
  smtp.messages.length = 0;
  const onServer = await s.ok("GET", "mail");
  assert.deepEqual(
    [onServer.enabled, onServer.source, onServer.settings.host],
    [true, "server", "127.0.0.1"],
  );
  assert.ok(!JSON.stringify(onServer).includes(smtp.pass));
  assert.equal((await s.ok("POST", "mail/test", {})).ok, true);
  assert.match(smtp.messages[0].raw, /Server CRM/);
  assert.equal(
    await queueMail(
      s.runtime,
      s.W,
      "invitation",
      { to: "q@q.test", subject: "s", text: "t" },
      { server },
    ),
    "queued",
  );
  const override = await s.ok("PUT", "mail", { ...body(), fromName: "Own" });
  assert.equal(override.source, "workspace");
  assert.equal((await s.ok("DELETE", "mail")).source, "server");

  console.log(
    "Mail integration passed: off by default, admin-only setup, validation, encrypted password never returned, test email with readable errors, password re-entry on a new server, queued sends with retries and log, hourly cap, server-wide SMTP_URL with workspace override.",
  );
} finally {
  await fx.close();
  await fxServer.close();
  await smtp.close();
}
