import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { hashPassword } from "better-auth/crypto";
import { createAuth } from "../server/dist/auth.js";
import { buildServer } from "../server/dist/server.js";
import { provisionOwner } from "../server/dist/provision-owner.js";

// An isolated database, the real server and three signed-in people: `owner` and `member` in
// workspace A, and `other` who owns workspace B. Returns helpers for calling the API.
export async function startApiFixture(
  prefix = "fx",
  { serverMail = null } = {},
) {
  const mailSecret = randomBytes(32).toString("hex");
  if (!process.env.DATABASE_URL)
    throw new Error("Set an installer DATABASE_URL.");
  const installer = new Pool({ connectionString: process.env.DATABASE_URL });
  const suffix = randomUUID().replaceAll("-", "");
  const database = `${prefix}_${suffix}`;
  const login = `${prefix}_${suffix}`;
  const password = randomBytes(24).toString("hex");
  const runtimePassword = randomBytes(24).toString("hex");
  const origin = "http://localhost:3000";
  await installer.query(`create database ${database}`);
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${database}`;
  const admin = new Pool({ connectionString: url.toString() });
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
  const other = { workspace_id: randomUUID(), user_id: randomUUID() };
  const member = randomUUID();
  for (const [id, email, name] of [
    [other.user_id, "b@example.test", "Other Owner"],
    [member, "member@example.test", "Member M"],
  ]) {
    await admin.query(
      `insert into public.auth_users (id,name,email,"emailVerified","createdAt","updatedAt") values($1,$3,$2,false,now(),now())`,
      [id, email, name],
    );
    await admin.query(
      `insert into public.auth_accounts (id,"userId","accountId","providerId",password,"createdAt","updatedAt") values($1,$2,$2,'credential',$3,now(),now())`,
      [randomUUID(), id, await hashPassword(password)],
    );
  }
  await admin.query(
    "insert into public.workspaces(id,name) values($1,'Workspace B')",
    [other.workspace_id],
  );
  await admin.query(
    "insert into public.workspace_members(workspace_id,user_id,role) values($1,$2,'owner'),($3,$4,'member')",
    [other.workspace_id, other.user_id, a.workspace_id, member],
  );
  await installer.query(
    `create role ${login} login password '${runtimePassword}'`,
  );
  await installer.query(`grant corecrm_runtime to ${login}`);
  url.username = login;
  url.password = runtimePassword;
  const runtime = new Pool({ connectionString: url.toString(), max: 5 });
  const auth = createAuth({
    pool: runtime,
    origin,
    secret: randomBytes(32).toString("hex"),
  });
  const app = await buildServer({
    checkDatabase: async () => undefined,
    identity: { auth, pool: runtime, origin },
    mail: { secret: mailSecret, server: serverMail },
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
  const cookies = {
    owner: await signIn("a@example.test"),
    other: await signIn("b@example.test"),
    member: await signIn("member@example.test"),
  };
  const W = a.workspace_id;
  const call = (method, path, payload, who = "owner") =>
    app.inject({
      method,
      url: path.startsWith("/") ? path : `/api/workspaces/${W}/${path}`,
      headers: { origin, ...(cookies[who] ? { cookie: cookies[who] } : {}) },
      ...(payload === undefined ? {} : { payload }),
    });
  // Calls that must succeed return the parsed body.
  const ok = async (method, path, payload, who, status = 200) => {
    const response = await call(method, path, payload, who);
    assert.equal(
      response.statusCode,
      status,
      `${method} ${path}: ${response.body}`,
    );
    return response.statusCode === 204 ? null : response.json();
  };
  // Calls that must be refused return the error body.
  const refused = async (method, path, payload, who, status = 400) => {
    const response = await call(method, path, payload, who);
    assert.equal(
      response.statusCode,
      status,
      `${method} ${path}: ${response.body}`,
    );
    return response.json();
  };
  const stages = (await ok("GET", "pipelines")).items[0].stages;
  const stage = (name) => stages.find((s) => s.name === name).id;
  async function close() {
    await app?.close();
    await runtime?.end();
    await admin?.end();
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
  return {
    admin,
    runtime,
    mailSecret,
    app,
    W,
    users: { owner: a.user_id, member, other: other.user_id },
    otherWorkspace: other.workspace_id,
    call,
    ok,
    refused,
    stage,
    close,
  };
}
