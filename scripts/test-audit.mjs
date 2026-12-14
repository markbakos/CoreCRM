import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";
import { cleanOldAudit } from "../server/dist/audit.js";

// The audit log: access and data-leaving actions are recorded with who and which key, only admins read it,
// it pages and exports safely, and old rows are removed by retention.
const fx = await startApiFixture("audit");
try {
  const { ok, refused, admin, runtime, app, W, users } = fx;
  const events = async (query = "") =>
    (await ok("GET", `audit-events${query}`)).items;

  // Admin only; a key never reads it.
  await refused("GET", "audit-events", undefined, "member", 403);
  await refused("GET", "audit-events", undefined, "other", 404);
  assert.deepEqual(await events(), []);

  // Keys.
  const made = await ok(
    "POST",
    "api-keys",
    { name: "=HYPERLINK(1)", scopes: ["companies:read"] },
    "owner",
    201,
  );
  let log = await events();
  assert.equal(log[0].kind, "key.created");
  assert.equal(log[0].actorId, users.owner);
  assert.equal(log[0].actorName, "Owner A");
  assert.equal(log[0].subject, "=HYPERLINK(1)");
  assert.deepEqual(log[0].detail.scopes, ["companies:read"]);
  assert.equal(
    JSON.stringify(log).includes(made.key),
    false,
    "the key itself is never logged",
  );

  // Use is noted about once an hour, and says which key.
  const use = () =>
    app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${W}/companies`,
      headers: { authorization: `Bearer ${made.key}` },
    });
  assert.equal((await use()).statusCode, 200);
  assert.equal((await use()).statusCode, 200);
  let used = await events("?kind=key.used");
  assert.equal(used.length, 1);
  assert.equal(used[0].apiKeyId, made.id);
  assert.equal(used[0].apiKeyName, "=HYPERLINK(1)");
  await admin.query(
    "update public.api_keys set last_used_at = now() - interval '2 hours' where id = $1",
    [made.id],
  );
  await use();
  assert.equal((await events("?kind=key.used")).length, 2);
  const noRead = await app.inject({
    method: "GET",
    url: `/api/v1/workspaces/${W}/audit-events`,
    headers: { authorization: `Bearer ${made.key}` },
  });
  assert.equal(noRead.statusCode, 404);
  await ok("DELETE", `api-keys/${made.id}`, undefined, "owner", 204);
  assert.equal((await events())[0].kind, "key.revoked");

  // Webhooks, members, settings, export, mail.
  process.env.WEBHOOKS_ALLOW_PRIVATE = "1";
  const hook = await ok(
    "POST",
    "webhooks",
    { name: "Hook", url: "http://127.0.0.1:9/h" },
    "owner",
    201,
  );
  await ok("PATCH", `webhooks/${hook.id}`, { active: false });
  await ok("DELETE", `webhooks/${hook.id}`, undefined, "owner", 204);
  await ok("PATCH", `members/${users.member}`, { role: "admin" }, "owner");
  await ok(
    "POST",
    "invitations",
    { email: "new@example.test", role: "member" },
    "owner",
    201,
  );
  await ok("GET", "export/workspace");
  const settings = await ok("GET", "settings");
  await ok("PATCH", "settings", {
    name: "Renamed",
    defaultCurrency: settings.defaultCurrency,
  });
  const kinds = (await events("?limit=100")).map((e) => e.kind);
  for (const kind of [
    "webhook.created",
    "webhook.updated",
    "webhook.deleted",
    "member.role_changed",
    "member.invited",
    "workspace.exported",
    "workspace.settings_changed",
  ])
    assert.ok(kinds.includes(kind), kind);
  assert.equal(
    JSON.stringify(await events("?limit=100")).includes("whsec_"),
    false,
    "secrets are never logged",
  );
  const role = (await events("?kind=member.role_changed"))[0];
  assert.equal(role.subject, "Member M", "people are named, not numbered");
  assert.equal(role.detail.role, "admin");
  await admin.query(
    "update public.workspace_members set role = 'member' where user_id = $1",
    [users.member],
  );

  // Filters: an exact kind, a family, a person, and paging with a cursor.
  assert.ok(
    (await events("?kind=webhook")).every((e) => e.kind.startsWith("webhook.")),
  );
  assert.equal((await events("?kind=webhook")).length, 3);
  assert.ok((await events(`?who=${users.owner}`)).length > 5);
  assert.equal((await events("?who=nobody")).length, 0);
  const page1 = await ok("GET", "audit-events?limit=4");
  assert.equal(page1.items.length, 4);
  assert.ok(page1.nextCursor);
  const page2 = await ok(
    "GET",
    `audit-events?limit=4&after=${page1.nextCursor}`,
  );
  assert.ok(page2.items[0].seq < page1.items.at(-1).seq);
  const all = await events("?limit=500");
  assert.equal(new Set(all.map((e) => e.id)).size, all.length);
  await refused("GET", "audit-events?limit=0", undefined, "owner");
  await refused("GET", "audit-events?kind=Bad%20Kind", undefined, "owner");
  await refused("GET", "audit-events?nonsense=1", undefined, "owner");

  // CSV: formulas are neutralised, quotes escaped, and exporting is itself logged.
  const csv = await fx.call("GET", "audit-events?format=csv&kind=key");
  assert.equal(csv.statusCode, 200);
  assert.match(csv.headers["content-type"], /text\/csv/);
  assert.match(csv.headers["content-disposition"], /attachment/);
  assert.ok(csv.body.includes(`"'=HYPERLINK(1)"`), csv.body);
  assert.ok(!csv.body.includes(`"=HYPERLINK`));
  assert.equal((await events("?kind=audit.exported")).length, 1);
  await refused("GET", "audit-events?format=csv", undefined, "member", 403);

  // Another workspace's log is its own.
  assert.deepEqual(
    (
      await ok(
        "GET",
        `/api/workspaces/${fx.otherWorkspace}/audit-events`,
        undefined,
        "other",
      )
    ).items,
    [],
  );

  // Nobody can rewrite history; retention removes only what is old.
  await assert.rejects(
    runtime.query("update public.audit_events set kind = 'x'"),
    /permission denied/,
  );
  const total = (
    await admin.query("select count(*)::int n from public.audit_events")
  ).rows[0].n;
  await admin.query(
    "update public.audit_events set occurred_at = now() - interval '500 days' where seq = (select min(seq) from public.audit_events)",
  );
  await cleanOldAudit(runtime);
  assert.equal(
    (await admin.query("select count(*)::int n from public.audit_events"))
      .rows[0].n,
    total - 1,
  );

  console.log(
    "Audit log passed: keys, key use, webhooks, members, invitations, settings and exports recorded with actor and key; admin-only, filters, paging, safe CSV, isolation, append-only and retention.",
  );
} finally {
  await fx.close();
}
