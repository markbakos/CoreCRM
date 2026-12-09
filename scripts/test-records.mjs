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
const database = `records_test_${suffix}`;
const login = `records_${suffix}`;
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
  const path = (workspace, kind, id = "") =>
    `/api/workspaces/${workspace}/${kind}${id ? "/" + id : ""}`;
  async function request(method, url, payload, cookie = cookieA) {
    return app.inject({
      method,
      url,
      headers: { origin, ...(cookie ? { cookie } : {}) },
      ...(payload === undefined ? {} : { payload }),
    });
  }
  const companyFields = {
    name: "Example",
    domain: "example.test",
    industry: "Software",
    notes: "",
    archivedAt: null,
  };
  assert.equal(
    (await request("GET", path(a.workspace_id, "companies"), undefined, ""))
      .statusCode,
    401,
  );
  assert.equal(
    (await request("GET", path(b.workspace_id, "companies"))).statusCode,
    404,
  );
  const companyAResponse = await request(
    "POST",
    path(a.workspace_id, "companies"),
    companyFields,
  );
  assert.equal(companyAResponse.statusCode, 201, companyAResponse.body);
  const companyA = companyAResponse.json();
  assert.equal(companyA.version, 1);
  const replayId = randomUUID();
  const replayFirst = await request("POST", path(a.workspace_id, "companies"), {
    ...companyFields,
    name: "Replay Co",
    requestId: replayId,
  });
  assert.equal(replayFirst.statusCode, 201, replayFirst.body);
  const replayRecord = replayFirst.json();
  assert.equal(
    (
      await request(
        "PATCH",
        path(a.workspace_id, "companies", replayRecord.id),
        { ...companyFields, name: "Replay Co edited", expectedVersion: 1 },
      )
    ).statusCode,
    200,
  );
  const replayRetry = await request("POST", path(a.workspace_id, "companies"), {
    ...companyFields,
    name: "Replay Co",
    requestId: replayId,
  });
  assert.equal(replayRetry.statusCode, 201, replayRetry.body);
  assert.equal(replayRetry.json().id, replayRecord.id);
  assert.equal(
    (
      await request("POST", path(a.workspace_id, "companies"), {
        ...companyFields,
        name: "Different values",
        requestId: replayId,
      })
    ).statusCode,
    409,
  );
  const companyBResponse = await request(
    "POST",
    path(b.workspace_id, "companies"),
    { ...companyFields, name: "Foreign Company" },
    cookieB,
  );
  assert.equal(companyBResponse.statusCode, 201, companyBResponse.body);
  const companyB = companyBResponse.json();
  for (const kind of ["companies", "contacts"]) {
    assert.equal(
      (await request("GET", path(a.workspace_id, kind, randomUUID())))
        .statusCode,
      404,
    );
    assert.equal(
      (await request("GET", path(a.workspace_id, kind) + "?limit=101"))
        .statusCode,
      400,
    );
    assert.equal(
      (await request("GET", path(a.workspace_id, kind) + "?after=invalid"))
        .statusCode,
      400,
    );
  }
  assert.equal(
    (await request("GET", path(a.workspace_id, "companies", companyB.id)))
      .statusCode,
    404,
  );
  assert.equal(
    (
      await request("PATCH", path(a.workspace_id, "companies", companyB.id), {
        ...companyFields,
        expectedVersion: 1,
      })
    ).statusCode,
    404,
  );
  assert.equal(
    (
      await request("POST", path(a.workspace_id, "companies"), {
        ...companyFields,
        workspace_id: b.workspace_id,
      })
    ).statusCode,
    400,
  );
  for (const id of [companyA.id, companyB.id, randomUUID()]) {
    assert.equal(
      (
        await request("POST", path(a.workspace_id, "companies"), {
          ...companyFields,
          id,
        })
      ).statusCode,
      400,
    );
  }
  assert.equal(
    (
      await request("PATCH", path(a.workspace_id, "companies", companyA.id), {
        ...companyFields,
        expectedVersion: 2_147_483_648,
      })
    ).statusCode,
    400,
  );
  const contactFields = {
    name: "Test Contact",
    email: "shared@example.test",
    phone: "",
    jobTitle: "",
    notes: "<script>alert(1)</script>",
    companyId: companyA.id,
    archivedAt: null,
  };
  const foreignContact = await request(
    "POST",
    path(a.workspace_id, "contacts"),
    { ...contactFields, companyId: companyB.id },
  );
  assert.equal(foreignContact.statusCode, 400, foreignContact.body);
  assert.ok(!foreignContact.body.includes(companyB.id));
  const contactResponse = await request(
    "POST",
    path(a.workspace_id, "contacts"),
    contactFields,
    cookieMember,
  );
  assert.equal(contactResponse.statusCode, 201, contactResponse.body);
  const contact = contactResponse.json();
  assert.equal(contact.notes, contactFields.notes);
  assert.equal(
    (await request("POST", path(a.workspace_id, "contacts"), contactFields))
      .statusCode,
    201,
    "Shared email is allowed",
  );
  assert.equal(
    (await request("POST", path(a.workspace_id, "companies"), companyFields))
      .statusCode,
    201,
    "Shared domain is allowed",
  );
  const list = await request(
    "GET",
    path(a.workspace_id, "companies") + "?limit=1",
  );
  assert.equal(list.statusCode, 200, list.body);
  assert.equal(list.json().items.length, 1);
  assert.ok(list.json().nextCursor);
  const next = await request(
    "GET",
    path(a.workspace_id, "companies") +
      "?limit=1&after=" +
      list.json().nextCursor,
  );
  assert.equal(next.json().items.length, 1);
  assert.notEqual(list.json().items[0].id, next.json().items[0].id);
  const last = await request(
    "GET",
    path(a.workspace_id, "companies") +
      "?limit=1&after=" +
      next.json().nextCursor,
  );
  assert.equal(last.json().items.length, 1);
  assert.equal(last.json().nextCursor, null);
  const literal = await request(
    "GET",
    path(a.workspace_id, "companies") + "?q=%25",
  );
  assert.equal(literal.json().items.length, 0, "Percent search is literal");
  const writes = await Promise.all(
    ["First change", "Second change"].map((name) =>
      request("PATCH", path(a.workspace_id, "companies", companyA.id), {
        ...companyFields,
        name,
        expectedVersion: 1,
      }),
    ),
  );
  assert.deepEqual(writes.map((r) => r.statusCode).sort(), [200, 409]);
  const current = writes.find((r) => r.statusCode === 200).json();
  assert.equal(current.version, 2);
  assert.equal(
    (
      await request("PATCH", path(a.workspace_id, "contacts", contact.id), {
        ...contactFields,
        companyId: companyB.id,
        expectedVersion: 1,
      })
    ).statusCode,
    400,
  );
  const unchanged = await request(
    "GET",
    path(a.workspace_id, "contacts", contact.id),
  );
  assert.equal(
    unchanged.json().version,
    1,
    "Failed association does not bump version",
  );
  assert.equal(unchanged.json().companyId, companyA.id);
  const archived = await request(
    "PATCH",
    path(a.workspace_id, "companies", companyA.id),
    {
      ...companyFields,
      archivedAt: new Date().toISOString(),
      expectedVersion: 2,
    },
  );
  assert.equal(archived.statusCode, 200, archived.body);
  const active = await request("GET", path(a.workspace_id, "companies"));
  assert.ok(!active.json().items.some((c) => c.id === companyA.id));
  const included = await request(
    "GET",
    path(a.workspace_id, "companies") + "?archived=include",
  );
  assert.ok(included.json().items.some((c) => c.id === companyA.id));
  assert.equal(
    (
      await request("PATCH", path(a.workspace_id, "companies", companyA.id), {
        ...companyFields,
        expectedVersion: 3,
      })
    ).statusCode,
    200,
  );
  assert.equal(
    (await request("DELETE", path(a.workspace_id, "companies", companyA.id)))
      .statusCode,
    404,
  );
  const csrf = await app.inject({
    method: "POST",
    url: path(a.workspace_id, "companies"),
    headers: { cookie: cookieA, origin: "https://attacker.example" },
    payload: companyFields,
  });
  assert.equal(csrf.statusCode, 403);
  const normalizedCsrf = await app.inject({
    method: "POST",
    url: path(a.workspace_id, "companies").replace("/api/", "/%61pi/"),
    headers: { cookie: cookieA, origin: "https://attacker.example" },
    payload: companyFields,
  });
  assert.equal(normalizedCsrf.statusCode, 403);
  await admin.query("delete from public.workspace_members where user_id=$1", [
    member,
  ]);
  assert.equal(
    (
      await request(
        "GET",
        path(a.workspace_id, "contacts"),
        undefined,
        cookieMember,
      )
    ).statusCode,
    404,
  );
  assert.equal(
    (
      await request(
        "POST",
        path(a.workspace_id, "companies"),
        companyFields,
        cookieMember,
      )
    ).statusCode,
    404,
  );
  console.log(
    "Relationship API integration passed: persisted CRUD, scoped reads/writes/links, shared-member access, strict input, bounded cursors, literal search, concurrent version conflicts, archive/restore and revoked access.",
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
