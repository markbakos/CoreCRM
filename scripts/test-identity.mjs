import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { createAuth } from "../server/dist/auth.js";
import { buildServer } from "../server/dist/server.js";
import {
  provisionOwner,
  recoverAccount,
} from "../server/dist/provision-owner.js";

if (!process.env.DATABASE_URL)
  throw new Error(
    "Set DATABASE_URL to an installer connection. This test creates and drops its own isolated database.",
  );
const installer = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 2,
});
const suffix = randomUUID().replaceAll("-", "");
const database = `identity_test_${suffix}`;
const login = `identity_${suffix}`;
const password = randomBytes(24).toString("hex");
const origin = "http://localhost:3000";
const owner = {
  workspace: "Test workspace",
  name: "Test Owner",
  email: "owner@example.test",
  password: randomBytes(24).toString("hex"),
};
let admin, runtime, app;
try {
  await installer.query(`create database ${database}`);
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${database}`;
  admin = new Pool({ connectionString: url.toString(), max: 3 });
  await admin.query(
    await readFile(new URL("../server/schema.sql", import.meta.url), "utf8"),
  );
  await installer.query(`create role ${login} login password '${password}'`);
  await installer.query(`grant corecrm_runtime to ${login}`);
  url.username = login;
  url.password = password;
  runtime = new Pool({ connectionString: url.toString(), max: 3 });
  const results = await Promise.all([
    provisionOwner(admin, owner),
    provisionOwner(admin, owner),
  ]);
  assert.deepEqual(results.sort(), ["created", "initialized"]);
  await assert.rejects(
    provisionOwner(admin, { ...owner, email: "other@example.test" }),
  );
  assert.equal(
    (await admin.query("select count(*)::int as n from public.auth_users"))
      .rows[0].n,
    1,
  );
  assert.equal(
    (await admin.query("select count(*)::int as n from public.workspaces"))
      .rows[0].n,
    1,
  );
  for (const query of [
    "create table public.forbidden (id int)",
    "update public.workspace_members set role = 'admin'",
    "update public.auth_accounts set password = 'forged'",
    "delete from public.workspaces",
  ])
    await assert.rejects(runtime.query(query), (e) => e.code === "42501");

  const auth = createAuth({
    pool: runtime,
    origin,
    secret: randomBytes(32).toString("hex"),
  });
  app = await buildServer({
    checkDatabase: async () => undefined,
    identity: { auth, pool: runtime, origin },
  });
  assert.equal((await app.inject("/api/session")).statusCode, 401);
  const credentials = { email: owner.email, password: owner.password };
  for (const route of [
    "/api/auth/sign-up/email",
    "/api/auth/request-password-reset",
    "/api/auth/reset-password",
    "/api/auth/get-session",
  ]) {
    assert.equal(
      (
        await app.inject({
          method: "POST",
          url: route,
          headers: { origin },
          payload: credentials,
        })
      ).statusCode,
      404,
    );
  }
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/auth/sign-in/email",
        headers: { origin: "https://attacker.example" },
        payload: credentials,
      })
    ).statusCode,
    403,
  );
  const response = await app.inject({
    method: "POST",
    url: "/api/auth/sign-in/email",
    headers: { origin },
    payload: credentials,
  });
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.headers["cache-control"], "no-store");
  const cookies = response.cookies;
  assert.ok(cookies.length > 0);
  assert.ok(cookies.every((c) => c.httpOnly && c.sameSite === "Lax"));
  const cookie = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  const session = await app.inject({
    url: "/api/session",
    headers: { cookie },
  });
  assert.equal(session.statusCode, 200, session.body);
  assert.equal(session.json().workspaces[0].role, "owner");
  assert.ok(!session.body.includes(owner.password));
  assert.ok(!session.body.includes("token"));
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/auth/sign-out",
        headers: { cookie, origin: "https://attacker.example" },
        payload: {},
      })
    ).statusCode,
    403,
  );
  const newPassword = randomBytes(24).toString("hex");
  await assert.rejects(
    recoverAccount(admin, {
      email: "missing@example.test",
      password: newPassword,
    }),
  );
  const installerUrl = new URL(process.env.DATABASE_URL);
  installerUrl.pathname = `/${database}`;
  const recoveryOutput = execFileSync(
    process.execPath,
    [
      fileURLToPath(new URL("../server/dist/owner-cli.js", import.meta.url)),
      "--recover",
    ],
    {
      input: JSON.stringify({ email: owner.email, password: newPassword }),
      env: { ...process.env, DATABASE_URL: installerUrl.toString() },
      encoding: "utf8",
    },
  );
  assert.ok(recoveryOutput.includes("sessions revoked"));
  assert.ok(!recoveryOutput.includes(newPassword));
  assert.equal(
    (await app.inject({ url: "/api/session", headers: { cookie } })).statusCode,
    401,
  );
  const oldLogin = await app.inject({
    method: "POST",
    url: "/api/auth/sign-in/email",
    headers: { origin },
    payload: credentials,
  });
  assert.equal(oldLogin.statusCode, 401);
  credentials.password = newPassword;
  const newLogin = await app.inject({
    method: "POST",
    url: "/api/auth/sign-in/email",
    headers: { origin },
    payload: credentials,
  });
  assert.equal(newLogin.statusCode, 200, newLogin.body);
  const newCookie = newLogin.cookies
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  await admin.query("delete from public.workspace_members");
  assert.equal(
    (await app.inject({ url: "/api/session", headers: { cookie: newCookie } }))
      .statusCode,
    403,
  );
  const logout = await app.inject({
    method: "POST",
    url: "/api/auth/sign-out",
    headers: { cookie: newCookie, origin },
    payload: {},
  });
  assert.equal(logout.statusCode, 200, logout.body);
  assert.ok(logout.cookies.some((c) => c.maxAge === 0));
  assert.equal(
    (await app.inject({ url: "/api/session", headers: { cookie } })).statusCode,
    401,
  );

  const limited = [];
  for (let i = 0; i < 7; i++) {
    limited.push(
      (
        await app.inject({
          method: "POST",
          url: "/api/auth/sign-in/email",
          headers: { origin, "x-forwarded-for": `203.0.113.${i}` },
          remoteAddress: "192.0.2.4",
          payload: { ...credentials, password: "incorrect-password" },
        })
      ).statusCode,
    );
  }
  assert.equal(
    limited.at(-1),
    429,
    "Spoofed forwarded IP must not evade throttling",
  );
  console.log(
    "Identity integration passed: atomic setup, runtime privileges, session/login/logout, route/origin denials, removed membership, throttling.",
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
