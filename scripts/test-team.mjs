import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { hashPassword } from "better-auth/crypto";
import { createAuth } from "../server/dist/auth.js";
import { buildServer } from "../server/dist/server.js";
import { provisionOwner } from "../server/dist/provision-owner.js";

if (!process.env.DATABASE_URL)
  throw new Error(
    "Set an installer DATABASE_URL. Tests create and remove an isolated database and login.",
  );
const installer = new Pool({ connectionString: process.env.DATABASE_URL });
const suffix = randomUUID().replaceAll("-", "");
const database = `team_test_${suffix}`;
const login = `team_${suffix}`;
const runtimePassword = randomBytes(24).toString("hex");
const password = randomBytes(24).toString("hex");
const origin = "http://localhost:3000";
let admin, runtime, app;
try {
  await installer.query(`create database ${database}`);
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${database}`;
  admin = new Pool({ connectionString: url.toString() });
  await admin.query(
    await readFile(new URL("../server/schema.sql", import.meta.url), "utf8"),
  );
  await provisionOwner(admin, {
    workspace: "Workspace A",
    name: "Owner A",
    email: "a@example.test",
    password,
  });
  const a = (
    await admin.query(
      "select workspace_id, user_id from public.workspace_members",
    )
  ).rows[0];
  const b = { workspace_id: randomUUID(), user_id: randomUUID() };
  const member = randomUUID();
  for (const [id, email] of [
    [b.user_id, "b@example.test"],
    [member, "member@example.test"],
  ]) {
    await admin.query(
      `insert into public.auth_users (id,name,email,"emailVerified","createdAt","updatedAt") values($1,'Test User',$2,false,now(),now())`,
      [id, email],
    );
    await admin.query(
      `insert into public.auth_accounts (id,"userId","accountId","providerId",password,"createdAt","updatedAt") values($1,$2,$2,'credential',$3,now(),now())`,
      [randomUUID(), id, await hashPassword(password)],
    );
  }
  await admin.query(
    "insert into public.workspaces(id,name) values($1,'Workspace B')",
    [b.workspace_id],
  );
  await admin.query(
    "insert into public.workspace_members(workspace_id,user_id,role) values($1,$2,'owner'),($3,$4,'member')",
    [b.workspace_id, b.user_id, a.workspace_id, member],
  );
  await installer.query(
    `create role ${login} login password '${runtimePassword}'`,
  );
  await installer.query(`grant corecrm_runtime to ${login}`);
  url.username = login;
  url.password = runtimePassword;
  runtime = new Pool({ connectionString: url.toString(), max: 5 });
  const auth = createAuth({
    pool: runtime,
    origin,
    secret: randomBytes(32).toString("hex"),
  });
  app = await buildServer({
    checkDatabase: async () => undefined,
    identity: { auth, pool: runtime, origin },
  });
  async function signIn(email) {
    const result = await app.inject({
      method: "POST",
      url: "/api/auth/sign-in/email",
      headers: { origin },
      payload: { email, password },
    });
    assert.equal(result.statusCode, 200, result.body);
    return result.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  }
  const cookieA = await signIn("a@example.test");
  const cookieB = await signIn("b@example.test");
  const cookieMember = await signIn("member@example.test");
  const W = a.workspace_id;
  const ws = (suffix = "") => `/api/workspaces/${W}/${suffix}`;
  async function call(method, path, payload, cookie = cookieA) {
    return app.inject({
      method,
      url: path,
      headers: { origin, ...(cookie ? { cookie } : {}) },
      ...(payload === undefined ? {} : { payload }),
    });
  }
  const ok = (response, status = 200) => {
    assert.equal(response.statusCode, status, response.body);
    return response.json();
  };
  const tokenOf = (link) => new URL(link).hash.replace("#join=", "");
  const lookup = (token) =>
    call("POST", "/api/invitations/lookup", { token }, "");
  const newPassword = "a-brand-new-password-1";
  const invite = async (email, role = "member", cookie = cookieA) =>
    call("POST", ws("invitations"), { email, role }, cookie);

  // Only owners and admins manage invitations.
  assert.equal(
    (await invite("x@example.test", "member", cookieMember)).statusCode,
    403,
  );
  assert.equal(
    (await call("GET", ws("invitations"), undefined, cookieMember)).statusCode,
    403,
  );
  assert.equal(
    (await call("GET", ws("invitations"), undefined, cookieB)).statusCode,
    404,
  );
  for (const bad of [
    { email: "nope", role: "member" },
    { email: "a@b.test", role: "owner" },
    { email: "a@b.test", role: "member", extra: 1 },
  ])
    assert.equal((await call("POST", ws("invitations"), bad)).statusCode, 400);
  assert.equal(
    (await invite("a@example.test")).statusCode,
    409,
    "Existing members cannot be invited",
  );

  // Full lifecycle: invite, preview, accept with a new account, sign in, no replay.
  const first = ok(await invite("New.Person@Example.test"), 201);
  assert.equal(first.email, "new.person@example.test");
  assert.equal(first.role, "member");
  const token = tokenOf(first.link);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(
    !JSON.stringify(ok(await call("GET", ws("invitations")))).includes(token),
    "Tokens are never listed",
  );
  assert.equal(
    (
      await admin.query(
        "select count(*)::int n from public.workspace_invitations where token_hash = $1",
        [token],
      )
    ).rows[0].n,
    0,
    "Only a hash is stored",
  );
  assert.equal(ok(await call("GET", ws("invitations"))).items.length, 1);
  const preview = ok(await lookup(token));
  assert.deepEqual(
    {
      workspace: preview.workspace,
      role: preview.role,
      email: preview.email,
      hasAccount: preview.hasAccount,
    },
    {
      workspace: "Workspace A",
      role: "member",
      email: "new.person@example.test",
      hasAccount: false,
    },
  );
  assert.equal((await lookup("short")).statusCode, 400);
  assert.equal((await lookup("A".repeat(43))).statusCode, 404);
  assert.equal(
    (
      await call(
        "POST",
        "/api/invitations/accept",
        { token, name: "New Person", password: "short" },
        "",
      )
    ).statusCode,
    400,
  );
  ok(
    await call(
      "POST",
      "/api/invitations/accept",
      { token, name: "New Person", password: newPassword },
      "",
    ),
    201,
  );
  assert.equal(
    (await lookup(token)).statusCode,
    404,
    "Accepted invitations cannot be reused",
  );
  assert.equal(
    (
      await call(
        "POST",
        "/api/invitations/accept",
        { token, name: "Again", password: newPassword },
        "",
      )
    ).statusCode,
    404,
  );
  const signedUp = await app.inject({
    method: "POST",
    url: "/api/auth/sign-in/email",
    headers: { origin },
    payload: { email: "new.person@example.test", password: newPassword },
  });
  assert.equal(signedUp.statusCode, 200, signedUp.body);
  const cookieNew = signedUp.cookies
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  const newcomer = (
    await admin.query(
      "select id from public.auth_users where email = 'new.person@example.test'",
    )
  ).rows[0].id;
  assert.equal(
    (
      await admin.query(
        "select role from public.workspace_members where user_id = $1 and workspace_id = $2",
        [newcomer, W],
      )
    ).rows[0].role,
    "member",
  );
  assert.equal(
    ok(await call("GET", ws("settings"), undefined, cookieNew)).role,
    "member",
  );
  assert.equal(ok(await call("GET", ws("invitations"))).items.length, 0);

  // Resending replaces the link; expiry and revocation stop acceptance.
  const one = ok(await invite("later@example.test"), 201);
  const two = ok(await invite("later@example.test", "admin"), 201);
  assert.equal(
    (await lookup(tokenOf(one.link))).statusCode,
    404,
    "A resent invitation voids the earlier link",
  );
  assert.equal(ok(await lookup(tokenOf(two.link))).role, "admin");
  assert.equal(ok(await call("GET", ws("invitations"))).items.length, 1);
  await admin.query(
    "update public.workspace_invitations set expires_at = now() - interval '1 minute' where id = $1",
    [two.id],
  );
  assert.equal((await lookup(tokenOf(two.link))).statusCode, 404, "Expired");
  assert.equal(
    (
      await call(
        "POST",
        "/api/invitations/accept",
        { token: tokenOf(two.link), name: "Late", password: newPassword },
        "",
      )
    ).statusCode,
    404,
  );
  const three = ok(await invite("revoked@example.test"), 201);
  ok(await call("POST", ws(`invitations/${three.id}/revoke`), {}));
  assert.equal((await lookup(tokenOf(three.link))).statusCode, 404, "Revoked");
  assert.equal(
    (await call("POST", ws(`invitations/${three.id}/revoke`), {})).statusCode,
    404,
  );
  assert.equal(
    (await call("POST", ws(`invitations/${three.id}/revoke`), {}, cookieB))
      .statusCode,
    404,
  );

  // Invitations for an address that already has an account.
  const withAccount = ok(await invite("b@example.test"), 201);
  assert.equal(ok(await lookup(tokenOf(withAccount.link))).hasAccount, true);
  assert.equal(
    (
      await call(
        "POST",
        "/api/invitations/accept",
        { token: tokenOf(withAccount.link), name: "B", password: newPassword },
        "",
      )
    ).statusCode,
    409,
  );
  assert.equal(
    (
      await call(
        "POST",
        "/api/invitations/accept-signed-in",
        { token: tokenOf(withAccount.link) },
        cookieMember,
      )
    ).statusCode,
    403,
    "The signed-in email must match the invitation",
  );
  assert.equal(
    (
      await call(
        "POST",
        "/api/invitations/accept-signed-in",
        { token: tokenOf(withAccount.link) },
        "",
      )
    ).statusCode,
    401,
  );
  ok(
    await call(
      "POST",
      "/api/invitations/accept-signed-in",
      { token: tokenOf(withAccount.link) },
      cookieB,
    ),
    201,
  );
  assert.equal(
    (
      await admin.query(
        "select count(*)::int n from public.workspace_members where user_id = $1",
        [b.user_id],
      )
    ).rows[0].n,
    2,
  );

  // Two people racing on one link: exactly one account is created.
  const race = ok(await invite("race@example.test"), 201);
  const results = await Promise.all(
    [1, 2, 3].map((n) =>
      call(
        "POST",
        "/api/invitations/accept",
        {
          token: tokenOf(race.link),
          name: `Racer ${n}`,
          password: newPassword,
        },
        "",
      ),
    ),
  );
  assert.deepEqual(results.map((r) => r.statusCode).sort(), [201, 404, 404]);
  assert.equal(
    (
      await admin.query(
        "select count(*)::int n from public.auth_users where email = 'race@example.test'",
      )
    ).rows[0].n,
    1,
  );

  // Roles: owner promotes, nobody touches the owner, members cannot manage.
  const memberId = (
    await admin.query(
      "select id from public.auth_users where email = 'member@example.test'",
    )
  ).rows[0].id;
  assert.equal(
    (
      await call(
        "PATCH",
        ws(`members/${memberId}`),
        { role: "admin" },
        cookieMember,
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (await call("PATCH", ws(`members/${memberId}`), { role: "owner" }))
      .statusCode,
    400,
  );
  ok(await call("PATCH", ws(`members/${memberId}`), { role: "admin" }));
  assert.equal(
    (
      await call(
        "PATCH",
        ws(`members/${a.user_id}`),
        { role: "member" },
        cookieMember,
      )
    ).statusCode,
    400,
    "The owner's role cannot be changed",
  );
  assert.equal(
    (await call("PATCH", ws(`members/${randomUUID()}`), { role: "member" }))
      .statusCode,
    404,
  );
  ok(await call("PATCH", ws(`members/${memberId}`), { role: "member" }));

  // Removal reassigns or unassigns deals; the owner stays.
  const stage = (
    await admin.query(
      "select id from public.pipeline_stages where workspace_id = $1 limit 1",
      [W],
    )
  ).rows[0].id;
  const makeDeal = async (title, ownerId) =>
    ok(
      await call("POST", ws("deals"), {
        title,
        companyId: null,
        contactId: null,
        ownerId,
        amountMinor: 100,
        nextAction: "",
        notes: "",
        stageId: stage,
      }),
      201,
    );
  const d1 = await makeDeal("Newcomer deal 1", newcomer);
  const d2 = await makeDeal("Newcomer deal 2", newcomer);
  assert.equal(ok(await call("GET", ws(`members/${newcomer}/deals`))).count, 2);
  assert.equal(
    (
      await call("POST", ws(`members/${newcomer}/remove`), {
        reassignTo: newcomer,
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await call("POST", ws(`members/${newcomer}/remove`), {
        reassignTo: randomUUID(),
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await call(
        "POST",
        ws(`members/${newcomer}/remove`),
        { reassignTo: null },
        cookieMember,
      )
    ).statusCode,
    403,
  );
  ok(
    await call("POST", ws(`members/${newcomer}/remove`), {
      reassignTo: a.user_id,
    }),
  );
  const moved = ok(await call("GET", ws(`deals/${d1.id}`)));
  assert.equal(moved.ownerId, a.user_id);
  assert.equal(
    (await call("GET", ws("settings"), undefined, cookieNew)).statusCode,
    404,
    "A removed member loses access immediately",
  );
  assert.equal(
    (
      await call("POST", ws(`members/${a.user_id}/remove`), {
        reassignTo: null,
      })
    ).statusCode,
    409,
    "The owner cannot be removed",
  );
  ok(await call("PATCH", ws(`members/${memberId}`), { role: "admin" }));
  assert.equal(
    (
      await call(
        "POST",
        ws(`members/${a.user_id}/remove`),
        { reassignTo: null },
        cookieMember,
      )
    ).statusCode,
    409,
  );
  ok(await call("PATCH", ws(`members/${memberId}`), { role: "member" }));
  const unowned = await makeDeal("Leaver deal", memberId);
  ok(
    await call(
      "POST",
      ws(`members/${memberId}/remove`),
      { reassignTo: null },
      cookieMember,
    ),
  );
  assert.equal(
    ok(await call("GET", ws(`deals/${unowned.id}`))).ownerId,
    null,
    "Deals become unassigned",
  );
  assert.ok(d2.id);

  // Admins cannot remove other admins; ownership transfer needs the owner's password.
  const peerA = await (async () => {
    const t = ok(await invite("admin1@example.test", "admin"), 201);
    ok(
      await call(
        "POST",
        "/api/invitations/accept",
        { token: tokenOf(t.link), name: "Admin One", password: newPassword },
        "",
      ),
      201,
    );
    return (
      await admin.query(
        "select id from public.auth_users where email = 'admin1@example.test'",
      )
    ).rows[0].id;
  })();
  const peerB = await (async () => {
    const t = ok(await invite("admin2@example.test", "admin"), 201);
    ok(
      await call(
        "POST",
        "/api/invitations/accept",
        { token: tokenOf(t.link), name: "Admin Two", password: newPassword },
        "",
      ),
      201,
    );
    return (
      await admin.query(
        "select id from public.auth_users where email = 'admin2@example.test'",
      )
    ).rows[0].id;
  })();
  const signIn2 = async (email, pw) => {
    const r = await app.inject({
      method: "POST",
      url: "/api/auth/sign-in/email",
      headers: { origin },
      payload: { email, password: pw },
    });
    assert.equal(r.statusCode, 200, r.body);
    return r.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  };
  const cookieAdmin1 = await signIn2("admin1@example.test", newPassword);
  assert.equal(
    (
      await call(
        "POST",
        ws(`members/${peerB}/remove`),
        { reassignTo: null },
        cookieAdmin1,
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await call(
        "POST",
        ws("transfer-ownership"),
        { userId: peerA, password },
        cookieAdmin1,
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await call("POST", ws("transfer-ownership"), {
        userId: peerA,
        password: "wrong-password-123",
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await call("POST", ws("transfer-ownership"), {
        userId: a.user_id,
        password,
      })
    ).statusCode,
    400,
    "Cannot transfer to yourself",
  );
  assert.equal(
    (
      await call("POST", ws("transfer-ownership"), {
        userId: randomUUID(),
        password,
      })
    ).statusCode,
    400,
  );
  ok(await call("POST", ws("transfer-ownership"), { userId: peerA, password }));
  const roles = Object.fromEntries(
    (
      await admin.query(
        "select user_id, role from public.workspace_members where workspace_id = $1",
        [W],
      )
    ).rows.map((r) => [r.user_id, r.role]),
  );
  assert.equal(roles[peerA], "owner");
  assert.equal(roles[a.user_id], "admin");
  assert.equal(Object.values(roles).filter((r) => r === "owner").length, 1);
  assert.equal(
    (await call("POST", ws("transfer-ownership"), { userId: peerB, password }))
      .statusCode,
    403,
    "The former owner cannot transfer again",
  );
  await assert.rejects(
    admin.query(
      "update public.workspace_members set role = 'owner' where workspace_id = $1 and user_id = $2",
      [W, peerB],
    ),
    /workspace_one_owner_idx/,
  );

  // The public endpoints are throttled.
  let limited = 0;
  for (let i = 0; i < 40 && !limited; i++)
    if ((await lookup("B".repeat(43))).statusCode === 429) limited += 1;
  assert.ok(limited > 0, "Invitation lookups must be rate limited");
  console.log(
    "Team API integration passed: invitation lifecycle (hash-only storage, replay, resend, expiry, revoke, existing accounts, concurrent accept), roles, removal with reassignment, immediate access loss, owner protections, password-checked ownership transfer and throttling.",
  );
} finally {
  await app?.close();
  await runtime?.end();
  await admin?.end();
  // pg pool shutdown can resolve before the backend socket finishes closing.
  for (let attempt = 0; attempt < 50; attempt++) {
    const sessions = await installer.query(
      "select count(*)::int as n from pg_stat_activity where datname = $1",
      [database],
    );
    if (sessions.rows[0].n === 0) break;
    await delay(100);
  }
  await installer.query(`drop database if exists ${database}`);
  await installer.query(`drop role if exists ${login}`);
  await installer.end();
}
