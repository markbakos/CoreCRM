import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";

// API keys: making them, what they may do, and every way they must fail.
const fx = await startApiFixture("apikeys");
try {
  const { ok, refused, admin, users, W, app } = fx;
  const v1 = (method, path, key, payload, extra = {}) =>
    app.inject({
      method,
      url: `/api/v1/workspaces/${extra.workspace ?? W}/${path}`,
      headers: {
        ...(key ? { authorization: `Bearer ${key}` } : {}),
        ...extra.headers,
      },
      ...(payload === undefined ? {} : { payload }),
    });
  const status = async (...args) => (await v1(...args)).statusCode;

  // Only owners and admins manage keys.
  await refused("GET", "api-keys", undefined, "member", 403);
  await refused(
    "POST",
    "api-keys",
    { name: "x", scopes: ["companies:read"] },
    "member",
    403,
  );
  await refused("POST", "api-keys", { name: "x", scopes: [] }, "owner");
  await refused(
    "POST",
    "api-keys",
    { name: "x", scopes: ["everything:all"] },
    "owner",
  );
  await refused(
    "POST",
    "api-keys",
    { name: "x", scopes: ["companies:read"], extra: 1 },
    "owner",
  );

  const made = await ok(
    "POST",
    "api-keys",
    {
      name: "Sync script",
      scopes: [
        "companies:read",
        "companies:write",
        "tasks:write",
        "deals:read",
      ],
    },
    "owner",
    201,
  );
  assert.match(made.key, /^crm_live_[0-9A-Za-z]{43}$/);
  assert.equal(made.prefix, made.key.slice(0, 13));
  assert.equal(made.createdByName, "Owner A");
  assert.ok(made.expiresAt, "expires in a year by default");
  assert.ok(
    Math.abs(new Date(made.expiresAt) - Date.now() - 365 * 864e5) < 36e5,
  );
  const key = made.key;

  // The key is stored only as a hash and listed without itself.
  const stored = (
    await admin.query("select key_hash from public.api_keys where id = $1", [
      made.id,
    ])
  ).rows[0];
  assert.equal(stored.key_hash.length, 32);
  const list = await ok("GET", "api-keys", undefined, "owner");
  assert.equal(list.items.length, 1);
  assert.ok(!JSON.stringify(list).includes(key));
  assert.ok(!("key" in list.items[0]));

  // It works under /api/v1 without an origin header, and sends only declared fields.
  const created = await v1("POST", "companies", key, {
    name: "From a script",
    industry: "Retail",
  });
  assert.equal(created.statusCode, 201, created.body);
  const company = created.json();
  assert.deepEqual(
    Object.keys(company).sort(),
    [
      "archivedAt",
      "contactCount",
      "custom",
      "domain",
      "id",
      "industry",
      "name",
      "notes",
      "tags",
      "version",
    ].sort(),
  );
  assert.equal(
    (await v1("GET", `companies/${company.id}`, key)).json().name,
    "From a script",
  );
  assert.equal(
    (await v1("GET", "companies?limit=5", key)).json().items.length,
    1,
  );

  // The change says which key made it, and who it acted as.
  const act = (
    await admin.query(
      "select actor_id, api_key_id from public.activities where subject_id = $1 and kind = 'created'",
      [company.id],
    )
  ).rows[0];
  assert.deepEqual(act, { actor_id: users.owner, api_key_id: made.id });
  assert.ok(
    (
      await admin.query(
        "select last_used_at from public.api_keys where id = $1",
        [made.id],
      )
    ).rows[0].last_used_at,
    "last use recorded",
  );

  // Scopes: a read-only scope cannot write, and a scope that is not granted cannot read.
  assert.equal(await status("GET", "contacts", key), 403);
  assert.equal(await status("POST", "contacts", key, { name: "No" }), 403);
  assert.equal(
    await status("POST", "deals", key, {
      title: "No",
      stageId: fx.stage("New"),
    }),
    403,
  );
  // The write scope lets a PATCH through to the route (what it accepts is tested with the v1 routes).
  assert.notEqual(
    await status("PATCH", `companies/${company.id}`, key, { industry: "x" }),
    403,
  );

  // Only declared routes are public; the key cannot manage keys or reach admin screens.
  for (const path of [
    "api-keys",
    "members",
    "settings",
    "imports",
    "invitations",
  ])
    assert.equal(await status("GET", path, key), 404, path);
  assert.equal(await status("DELETE", `api-keys/${made.id}`, key), 404);

  // Missing, malformed and unknown keys are refused alike.
  assert.equal(await status("GET", "companies"), 401);
  assert.equal(await status("GET", "companies", "nonsense"), 401);
  assert.equal(
    await status("GET", "companies", `crm_live_${"A".repeat(43)}`),
    401,
  );
  assert.equal(
    await status(
      "GET",
      "companies",
      key.slice(0, -1) + (key.endsWith("a") ? "b" : "a"),
    ),
    401,
  );
  // A cookie does not work on /api/v1, and a key does not work on the app's own routes.
  const cookieOnV1 = await app.inject({
    method: "GET",
    url: `/api/v1/workspaces/${W}/companies`,
    headers: { cookie: fx.cookies.owner },
  });
  assert.equal(cookieOnV1.statusCode, 401);
  const keyOnApp = await app.inject({
    method: "GET",
    url: `/api/workspaces/${W}/companies`,
    headers: { authorization: `Bearer ${key}` },
  });
  assert.equal(keyOnApp.statusCode, 401);
  // A bad key is not rescued by a good cookie.
  assert.equal(
    (
      await app.inject({
        method: "GET",
        url: `/api/v1/workspaces/${W}/companies`,
        headers: {
          authorization: "Bearer crm_live_bad",
          cookie: fx.cookies.owner,
        },
      })
    ).statusCode,
    401,
  );

  // A key is for one workspace.
  assert.equal(
    await status("GET", "companies", key, undefined, {
      workspace: fx.otherWorkspace,
    }),
    404,
  );
  const foreign = await app.inject({
    method: "GET",
    url: `/api/v1/workspaces/not-a-uuid/companies`,
    headers: { authorization: `Bearer ${key}` },
  });
  assert.equal(foreign.statusCode, 404);

  // Expired and revoked keys stop at once.
  const short = await ok(
    "POST",
    "api-keys",
    { name: "Short", scopes: ["companies:read"], expiresInDays: 1 },
    "owner",
    201,
  );
  assert.equal(await status("GET", "companies", short.key), 200);
  await admin.query(
    "update public.api_keys set expires_at = now() - interval '1 second' where id = $1",
    [short.id],
  );
  assert.equal(await status("GET", "companies", short.key), 401);
  const forever = await ok(
    "POST",
    "api-keys",
    { name: "Forever", scopes: ["companies:read"], expiresInDays: null },
    "owner",
    201,
  );
  assert.equal(forever.expiresAt, null);
  assert.equal(await status("GET", "companies", forever.key), 200);
  await ok("DELETE", `api-keys/${forever.id}`, undefined, "owner", 204);
  assert.equal(await status("GET", "companies", forever.key), 401);
  await refused("DELETE", `api-keys/${forever.id}`, undefined, "owner", 404);
  await refused("DELETE", `api-keys/${made.id}`, undefined, "member", 403);

  // Losing access to the workspace kills the person's keys; demotion limits them.
  await admin.query(
    "update public.workspace_members set role = 'admin' where user_id = $1",
    [users.member],
  );
  const memberKey = await ok(
    "POST",
    "api-keys",
    { name: "Member's", scopes: ["tasks:write", "tasks:read"] },
    "member",
    201,
  );
  assert.equal(
    await status("POST", "tasks", memberKey.key, { title: "Made by a key" }),
    201,
  );
  await admin.query(
    "update public.workspace_members set role = 'member' where user_id = $1",
    [users.member],
  );
  // The key still works for what a member may do ...
  assert.equal(await status("GET", "tasks", memberKey.key), 200);
  // ... but the person can no longer see or manage it.
  await refused("GET", "api-keys", undefined, "member", 403);
  await admin.query("delete from public.workspace_members where user_id = $1", [
    users.member,
  ]);
  assert.equal(await status("GET", "tasks", memberKey.key), 401);

  // Each key has its own limit, kept in the database, with a Retry-After.
  const slow = await ok(
    "POST",
    "api-keys",
    { name: "Slow", scopes: ["companies:read"], rateLimitPerMin: 2 },
    "owner",
    201,
  );
  assert.equal(await status("GET", "companies", slow.key), 200);
  assert.equal(await status("GET", "companies", slow.key), 200);
  const limited = await v1("GET", "companies", slow.key);
  assert.equal(limited.statusCode, 429);
  assert.equal(limited.headers["retry-after"], "60");
  assert.equal(
    await status("GET", "companies", key),
    200,
    "another key is not affected",
  );

  // Key use that fails never half-applies: a refused write leaves no row behind.
  const before = (
    await admin.query("select count(*)::int as n from public.companies")
  ).rows[0].n;
  assert.equal(
    await status("POST", "companies", key, { name: "", industry: "x" }),
    400,
  );
  assert.equal(
    (await admin.query("select count(*)::int as n from public.companies"))
      .rows[0].n,
    before,
  );

  console.log(
    "API keys passed: admin-only management, hashed storage, scopes, attribution, declared routes only, refusal of bad, expired, revoked, foreign and orphaned keys, rate limit.",
  );
} finally {
  await fx.close();
}
