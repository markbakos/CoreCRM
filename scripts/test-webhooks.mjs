import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import http from "node:http";
import { startApiFixture } from "./api-fixture.mjs";
import { createJobWorker } from "../server/dist/jobs.js";
import { webhookDeliveryHandler } from "../server/dist/webhooks.js";
import { isPublicAddress, postJson } from "../server/dist/webhook-fetch.js";

// Webhooks: a change queues a signed delivery in the same transaction, the job queue sends it with retries, and the
// sender cannot be pointed at the server's own network.
process.env.WEBHOOKS_ALLOW_PRIVATE = "1"; // so this test can listen on localhost
const fx = await startApiFixture("hooks");
const received = [];
let answer = 200;
const receiver = http.createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    received.push({ headers: request.headers, body });
    response.writeHead(answer).end("ok");
  });
});
await new Promise((resolve) => receiver.listen(0, "127.0.0.1", resolve));
const target = `http://127.0.0.1:${receiver.address().port}/hook`;
try {
  const { ok, refused, admin, runtime, W, users } = fx;
  const worker = createJobWorker({
    pool: runtime,
    handlers: {
      "webhook.deliver": webhookDeliveryHandler(runtime, {
        allowPrivate: true,
      }),
    },
  });
  const sendDue = async () => {
    await admin.query(
      "update public.jobs set run_at = now() where status = 'queued'",
    );
    await worker.tick();
  };
  const deliveries = async (id) =>
    (await ok("GET", `webhooks/${id}/deliveries`)).items;

  // Managing: admins only, the secret once, addresses checked.
  await refused("GET", "webhooks", undefined, "member", 403);
  await refused("POST", "webhooks", { name: "x", url: target }, "member", 403);
  await refused("GET", "webhooks", undefined, "other", 404);
  const hook = await ok(
    "POST",
    "webhooks",
    { name: "Everything", url: target },
    "owner",
    201,
  );
  assert.match(hook.secret, /^whsec_/);
  assert.equal((await ok("GET", "webhooks")).items[0].secret, undefined);
  assert.equal(
    JSON.stringify(await ok("GET", "webhooks")).includes(hook.secret),
    false,
  );
  await refused(
    "POST",
    "webhooks",
    { name: "x", url: "ftp://example.com" },
    "owner",
  );
  await refused(
    "POST",
    "webhooks",
    { name: "x", url: "https://user:pw@example.com" },
    "owner",
  );
  await refused(
    "POST",
    "webhooks",
    { name: "x", url: target, extra: 1 },
    "owner",
  );
  process.env.WEBHOOKS_ALLOW_PRIVATE = "0";
  for (const url of [
    "http://example.com/h",
    "https://localhost/h",
    "https://127.0.0.1/h",
    "https://[::1]/h",
    "https://169.254.169.254/latest",
    "https://10.0.0.5/h",
    "https://[::ffff:7f00:1]/h",
  ])
    await refused("POST", "webhooks", { name: "bad", url }, "owner");
  process.env.WEBHOOKS_ALLOW_PRIVATE = "1";

  assert.ok(
    (await ok("GET", "webhooks/events")).items.some(
      (e) => e.id === "stage_changed",
    ),
  );
  await refused(
    "POST",
    "webhooks",
    { name: "x", url: target, events: ["nonsense"] },
    "owner",
  );
  await refused("GET", "webhooks/events", undefined, "member", 403);

  // A change queues a signed delivery.
  const company = await ok("POST", "companies", { name: "Acme" }, "owner", 201);
  const kind = (
    await admin.query(
      "select kind from public.activities order by seq desc limit 1",
    )
  ).rows[0].kind;
  assert.equal((await deliveries(hook.id)).length, 1);
  assert.equal(received.length, 0, "nothing is sent inside the request");
  await worker.tick();
  assert.equal(received.length, 1);
  const first = received[0];
  const event = JSON.parse(first.body);
  assert.equal(event.type, kind);
  assert.equal(event.workspaceId, W);
  assert.equal(event.subject.id, company.id);
  assert.equal(event.actorId, users.owner);
  assert.equal(event.viaApiKey, false);
  const [, t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(
    first.headers["corecrm-signature"],
  );
  assert.equal(
    v1,
    createHmac("sha256", hook.secret)
      .update(`${t}.${first.body}`)
      .digest("hex"),
  );
  assert.ok(Math.abs(Date.now() / 1000 - Number(t)) < 60);
  assert.equal(first.headers["corecrm-event"], kind);
  assert.equal((await deliveries(hook.id))[0].status, "success");

  // Choosing events: this one only wants something that did not happen.
  const picky = await ok(
    "POST",
    "webhooks",
    { name: "Picky", url: target, events: ["archived"] },
    "owner",
    201,
  );
  await ok("POST", "companies", { name: "Beta" }, "owner", 201);
  assert.equal((await deliveries(picky.id)).length, 0);
  await sendDue();
  assert.equal(received.length, 2);

  // A change made with an API key says so.
  const { key } = await ok(
    "POST",
    "api-keys",
    { name: "k", scopes: ["companies:write"] },
    "owner",
    201,
  );
  const viaKey = await fx.app.inject({
    method: "POST",
    url: `/api/v1/workspaces/${W}/companies`,
    headers: { authorization: `Bearer ${key}` },
    payload: { name: "Via key" },
  });
  assert.equal(viaKey.statusCode, 201);
  await sendDue();
  assert.equal(JSON.parse(received.at(-1).body).viaApiKey, true);

  // A change that fails sends nothing.
  const before = (
    await admin.query("select count(*)::int n from public.webhook_deliveries")
  ).rows[0].n;
  await refused("POST", "companies", { name: "" }, "owner");
  assert.equal(
    (await admin.query("select count(*)::int n from public.webhook_deliveries"))
      .rows[0].n,
    before,
  );

  // Retries: a failing receiver is tried again later, then succeeds.
  answer = 500;
  await ok("POST", "companies", { name: "Gamma" }, "owner", 201);
  await worker.tick();
  let log = await deliveries(hook.id);
  assert.equal(log[0].status, "pending");
  assert.equal(log[0].attempts, 1);
  assert.equal(log[0].responseStatus, 500);
  assert.match(log[0].error, /500/);
  await worker.tick();
  assert.equal(
    (await deliveries(hook.id))[0].attempts,
    1,
    "waits before the next try",
  );
  answer = 200;
  await sendDue();
  assert.equal((await deliveries(hook.id))[0].status, "success");
  assert.equal((await deliveries(hook.id))[0].attempts, 2);

  // Giving up: after the last try the delivery fails, and enough failures in a row switch the webhook off.
  await admin.query(
    "update public.webhooks set consecutive_failures = 9 where id = $1",
    [hook.id],
  );
  answer = 500;
  await ok("POST", "companies", { name: "Delta" }, "owner", 201);
  for (let i = 0; i < 6; i++) await sendDue();
  log = await deliveries(hook.id);
  assert.equal(log[0].status, "failed");
  assert.equal(log[0].attempts, 6);
  const off = (await ok("GET", "webhooks")).items.find((w) => w.id === hook.id);
  assert.equal(off.active, false);
  assert.match(off.disabledReason, /10 deliveries/);
  const count = received.length;
  await ok("POST", "companies", { name: "Epsilon" }, "owner", 201);
  await sendDue();
  assert.equal(received.length, count, "a switched-off webhook gets nothing");

  // Replay after fixing the receiver and switching the webhook back on.
  answer = 200;
  await ok("PATCH", `webhooks/${hook.id}`, { active: true });
  await ok(
    "POST",
    `webhooks/${hook.id}/deliveries/${log[0].id}/replay`,
    undefined,
    "owner",
    202,
  );
  await sendDue();
  assert.equal(
    (await deliveries(hook.id)).find((d) => d.id === log[0].id).status,
    "success",
  );
  assert.equal(JSON.parse(received.at(-1).body).subject.type, "company");
  await refused(
    "POST",
    `webhooks/${hook.id}/deliveries/${log[0].id}/replay`,
    undefined,
    "member",
    403,
  );

  // The test event.
  const tested = await ok(
    "POST",
    `webhooks/${hook.id}/test`,
    undefined,
    "owner",
    202,
  );
  await sendDue();
  assert.equal(JSON.parse(received.at(-1).body).type, "webhook.test");
  assert.equal(
    (await deliveries(hook.id)).find((d) => d.id === tested.deliveryId).status,
    "success",
  );

  // Edits and deletion.
  assert.equal(
    (
      await ok("PATCH", `webhooks/${hook.id}`, {
        name: "Renamed",
        events: ["*"],
      })
    ).name,
    "Renamed",
  );
  process.env.WEBHOOKS_ALLOW_PRIVATE = "0";
  await refused(
    "PATCH",
    `webhooks/${hook.id}`,
    { url: "https://10.0.0.1/x" },
    "owner",
  );
  process.env.WEBHOOKS_ALLOW_PRIVATE = "1";
  await ok("DELETE", `webhooks/${picky.id}`, undefined, "owner", 204);
  await refused("DELETE", `webhooks/${picky.id}`, undefined, "owner", 404);

  // Another workspace's admin sees and touches nothing here (a different workspace path is refused outright).
  await refused(
    "GET",
    `webhooks/${hook.id}/deliveries`,
    undefined,
    "other",
    404,
  );
  const theirs = await ok(
    "GET",
    `/api/workspaces/${fx.otherWorkspace}/webhooks`,
    undefined,
    "other",
  );
  assert.deepEqual(theirs.items, []);
  await refused(
    "PATCH",
    `/api/workspaces/${fx.otherWorkspace}/webhooks/${hook.id}`,
    { name: "x" },
    "other",
    404,
  );
  await refused(
    "POST",
    `/api/workspaces/${fx.otherWorkspace}/webhooks/${hook.id}/test`,
    undefined,
    "other",
    404,
  );

  // Keys never manage webhooks, and the public API does not list them.
  const viaBearer = await fx.app.inject({
    method: "GET",
    url: `/api/v1/workspaces/${W}/webhooks`,
    headers: { authorization: `Bearer ${key}` },
  });
  assert.equal(viaBearer.statusCode, 404);

  // The sender itself: private ranges refused, however they are written, and by name too.
  for (const address of [
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "::1",
    "::",
    "fe80::1",
    "fd00::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:10.0.0.1",
    "64:ff9b::7f00:1",
    "224.0.0.1",
    "not-an-ip",
  ])
    assert.equal(isPublicAddress(address), false, address);
  for (const address of [
    "8.8.8.8",
    "93.184.216.34",
    "2606:4700:4700::1111",
    "::ffff:8.8.8.8",
  ])
    assert.equal(isPublicAddress(address), true, address);
  await assert.rejects(
    postJson(
      new URL(target.replace("127.0.0.1", "localhost")),
      "{}",
      {},
      { allowPrivate: false },
    ),
    /private network/,
  );
  await assert.rejects(
    postJson(new URL(target), "{}", {}, { allowPrivate: false }),
    /private network/,
  );
  // A delivery to a private address fails with that reason and sends nothing.
  const strict = createJobWorker({
    pool: runtime,
    handlers: {
      "webhook.deliver": webhookDeliveryHandler(runtime, {
        allowPrivate: false,
      }),
    },
  });
  const sent = received.length;
  await ok("POST", "companies", { name: "Zeta" }, "owner", 201);
  await admin.query(
    "update public.jobs set run_at = now() where status = 'queued'",
  );
  await strict.tick();
  assert.equal(received.length, sent);
  assert.match(
    (await deliveries(hook.id))[0].error,
    /https:\/\/|private network/,
  );

  console.log(
    "Webhooks passed: signed deliveries queued with the change, event filters, retries with backoff, giving up and switching off, replay, test event, admin-only management, workspace isolation and a sender that refuses private addresses.",
  );
} finally {
  receiver.close();
  await fx.close();
}
