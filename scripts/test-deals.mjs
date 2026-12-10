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
const database = `deals_test_${suffix}`;
const login = `deals_${suffix}`;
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
  const url2 = (workspace, kind, id = "") =>
    `/api/workspaces/${workspace}/${kind}${id ? "/" + id : ""}`;
  async function call(method, url, payload, cookie = cookieA) {
    return app.inject({
      method,
      url,
      headers: { origin, ...(cookie ? { cookie } : {}) },
      ...(payload === undefined ? {} : { payload }),
    });
  }
  const W = a.workspace_id;
  const ok = (response, status = 200) => {
    assert.equal(response.statusCode, status, response.body);
    return response.json();
  };

  // Settings, members and currency.
  const settings = ok(await call("GET", url2(W, "settings")));
  assert.equal(settings.defaultCurrency, "USD");
  assert.equal(settings.role, "owner");
  assert.equal(
    (await call("GET", url2(W, "settings"), undefined, "")).statusCode,
    401,
  );
  assert.equal(
    (await call("GET", url2(W, "settings"), undefined, cookieB)).statusCode,
    404,
  );
  assert.equal(
    (
      await call(
        "PATCH",
        url2(W, "settings"),
        { name: "Renamed", defaultCurrency: "EUR" },
        cookieMember,
      )
    ).statusCode,
    403,
  );
  for (const defaultCurrency of ["eur", "ZZZ", "EURO"])
    assert.equal(
      (await call("PATCH", url2(W, "settings"), { name: "X", defaultCurrency }))
        .statusCode,
      400,
    );
  assert.equal(
    ok(
      await call("PATCH", url2(W, "settings"), {
        name: "Workspace A",
        defaultCurrency: "EUR",
      }),
    ).defaultCurrency,
    "EUR",
  );
  const members = ok(
    await call("GET", url2(W, "members"), undefined, cookieMember),
  ).items;
  assert.deepEqual(members.map((m) => m.role).sort(), ["member", "owner"]);

  // Seeded pipeline and stage editing.
  const pipelines = ok(
    await call("GET", url2(W, "pipelines"), undefined, cookieMember),
  ).items;
  assert.equal(pipelines.length, 1);
  const pipeline = pipelines[0];
  assert.deepEqual(
    pipeline.stages.map((s) => s.name),
    ["New", "Qualified", "Proposal", "Negotiation", "Won", "Lost"],
  );
  const stageId = (name) => pipeline.stages.find((s) => s.name === name).id;
  assert.equal(
    (
      await call(
        "POST",
        url2(W, "pipelines"),
        { name: "Partners" },
        cookieMember,
      )
    ).statusCode,
    403,
  );
  const foreignStage = ok(
    await call("GET", url2(b.workspace_id, "pipelines"), undefined, cookieB),
  ).items;
  assert.equal(foreignStage.length, 0, "Workspace B has no seeded pipeline");

  // Deals: create, currency, owner rules, idempotent replay, validation.
  const dealBody = (extra = {}) => ({
    title: "Big deal",
    companyId: null,
    contactId: null,
    ownerId: a.user_id,
    amountMinor: 150000,
    notes: "",
    stageId: stageId("New"),
    ...extra,
  });
  const first = ok(await call("POST", url2(W, "deals"), dealBody()), 201);
  assert.equal(first.currency, "EUR", "Workspace default currency applies");
  assert.equal(first.amountMinor, 150000);
  assert.equal(first.ownerName, "Owner A");
  const usd = ok(
    await call(
      "POST",
      url2(W, "deals"),
      dealBody({ title: "US deal", currency: "USD", ownerId: null }),
    ),
    201,
  );
  assert.equal(usd.currency, "USD");
  assert.equal(usd.position, 1);
  const third = ok(
    await call(
      "POST",
      url2(W, "deals"),
      dealBody({ title: "Third", amountMinor: null }),
    ),
    201,
  );
  assert.equal(third.amountMinor, null);
  const requestId = randomUUID();
  const replayA = ok(
    await call(
      "POST",
      url2(W, "deals"),
      dealBody({ title: "Replay", requestId }),
    ),
    201,
  );
  ok(
    await call("PATCH", url2(W, "deals", replayA.id), {
      title: "Replay edited",
      companyId: null,
      contactId: null,
      ownerId: null,
      amountMinor: 1,
      currency: "JPY",
      notes: "",
      archivedAt: null,
      expectedCloseOn: null,
      closeReason: null,
      expectedVersion: 1,
    }),
  );
  const replayB = ok(
    await call(
      "POST",
      url2(W, "deals"),
      dealBody({ title: "Replay", requestId }),
    ),
    201,
  );
  assert.equal(
    replayB.id,
    replayA.id,
    "Retried create returns the original deal",
  );
  assert.equal(
    (
      await call(
        "POST",
        url2(W, "deals"),
        dealBody({ title: "Other", requestId }),
      )
    ).statusCode,
    409,
  );
  for (const bad of [
    dealBody({ ownerId: b.user_id }),
    dealBody({ stageId: randomUUID() }),
    dealBody({ currency: "usd" }),
    dealBody({ currency: "QQQ" }),
    dealBody({ amountMinor: -1 }),
    dealBody({ amountMinor: 1.5 }),
    { ...dealBody(), workspace_id: b.workspace_id },
    dealBody({ title: " " }),
  ])
    assert.ok(
      [400].includes((await call("POST", url2(W, "deals"), bad)).statusCode),
      JSON.stringify(bad),
    );
  assert.equal(
    (await call("GET", url2(W, "deals", first.id), undefined, cookieB))
      .statusCode,
    404,
  );

  // Version conflicts.
  const updateBody = (deal, extra = {}) => ({
    title: deal.title,
    companyId: null,
    contactId: null,
    ownerId: deal.ownerId,
    amountMinor: deal.amountMinor,
    currency: deal.currency,
    notes: deal.notes,
    archivedAt: null,
    expectedCloseOn: null,
    closeReason: null,
    expectedVersion: deal.version,
    ...extra,
  });
  const edited = ok(
    await call(
      "PATCH",
      url2(W, "deals", first.id),
      updateBody(first, { currency: "GBP", notes: "hi" }),
    ),
  );
  assert.equal(edited.currency, "GBP");
  assert.equal(edited.version, 2);
  assert.equal(
    (
      await call(
        "PATCH",
        url2(W, "deals", first.id),
        updateBody(first, { notes: "stale" }),
      )
    ).statusCode,
    409,
  );

  // Moves: reorder within stage and across stages without bumping other deals' versions.
  const list = async (extra = "") =>
    ok(
      await call(
        "GET",
        `${url2(W, "deals")}?pipelineId=${pipeline.id}${extra}`,
      ),
    );
  const names = async (stage) =>
    (await list()).items
      .filter((d) => d.stageId === stageId(stage))
      .map((d) => d.title);
  assert.deepEqual(await names("New"), [
    "Big deal",
    "US deal",
    "Third",
    "Replay edited",
  ]);
  const versionsBefore = Object.fromEntries(
    (await list()).items.map((d) => [d.id, d.version]),
  );
  const moved = ok(
    await call("POST", `${url2(W, "deals", third.id)}/move`, {
      stageId: stageId("New"),
      beforeId: first.id,
    }),
  );
  assert.equal(moved.position, 0);
  assert.deepEqual(await names("New"), [
    "Third",
    "Big deal",
    "US deal",
    "Replay edited",
  ]);
  const versionsAfter = Object.fromEntries(
    (await list()).items.map((d) => [d.id, d.version]),
  );
  assert.deepEqual(
    versionsAfter,
    versionsBefore,
    "Reordering must not change versions",
  );
  const toWon = ok(
    await call("POST", `${url2(W, "deals", usd.id)}/move`, {
      stageId: stageId("Won"),
      beforeId: null,
    }),
  );
  assert.equal(toWon.stageId, stageId("Won"));
  assert.equal(toWon.version, usd.version + 1);
  assert.deepEqual(await names("New"), ["Third", "Big deal", "Replay edited"]);
  assert.equal(
    (
      await call("POST", `${url2(W, "deals", usd.id)}/move`, {
        stageId: stageId("New"),
        beforeId: usd.id,
      })
    ).statusCode,
    400,
    "beforeId must be a deal in the destination stage",
  );
  assert.equal(
    (
      await call("POST", `${url2(W, "deals", usd.id)}/move`, {
        stageId: randomUUID(),
        beforeId: null,
      })
    ).statusCode,
    400,
  );
  const concurrent = await Promise.all(
    [first, third, replayA].map((deal) =>
      call("POST", `${url2(W, "deals", deal.id)}/move`, {
        stageId: stageId("Proposal"),
        beforeId: null,
      }),
    ),
  );
  assert.deepEqual(
    concurrent.map((r) => r.statusCode),
    [200, 200, 200],
  );
  assert.deepEqual(
    (await list()).items
      .filter((d) => d.stageId === stageId("Proposal"))
      .map((d) => d.position)
      .sort(),
    [0, 1, 2],
    "Concurrent moves must keep positions distinct",
  );

  // Search, owner filter, archive visibility.
  assert.equal((await list("&q=big")).items.length, 1);
  assert.equal(
    (await list("&q=%25")).items.length,
    0,
    "Search wildcards are literal",
  );
  assert.equal(
    (await list(`&ownerId=${a.user_id}`)).items.every(
      (d) => d.ownerId === a.user_id,
    ),
    true,
  );
  const toArchive = (await list()).items.find((d) => d.id === usd.id);
  ok(
    await call(
      "PATCH",
      url2(W, "deals", usd.id),
      updateBody(toArchive, { archivedAt: new Date().toISOString() }),
    ),
  );
  assert.equal(
    (await list()).items.some((d) => d.id === usd.id),
    false,
  );
  assert.equal(
    (await list("&archived=include")).items.some((d) => d.id === usd.id),
    true,
  );
  assert.equal(
    (
      await call(
        "GET",
        `${url2(b.workspace_id, "deals")}?pipelineId=${pipeline.id}`,
        undefined,
        cookieB,
      )
    ).json().items.length,
    0,
    "Other workspaces never see these deals",
  );

  // Pipeline editing: add/reorder/rename stages, protect stages that hold deals.
  const stagesOf = (p) =>
    p.stages.map(({ id, name, kind }) => ({ id, name, kind }));
  const current = ok(await call("GET", url2(W, "pipelines"))).items[0];
  assert.equal(
    (
      await call("PUT", url2(W, "pipelines", current.id), {
        name: "Sales",
        archivedAt: null,
        expectedVersion: current.version,
        stages: stagesOf(current).filter((s) => s.name !== "Proposal"),
      })
    ).statusCode,
    409,
    "A stage with deals cannot be removed",
  );
  const reshaped = ok(
    await call("PUT", url2(W, "pipelines", current.id), {
      name: "Main pipeline",
      archivedAt: null,
      expectedVersion: current.version,
      stages: [
        { name: "Discovery", kind: "open" },
        ...stagesOf(current).filter(
          (s) => !["Qualified", "Negotiation"].includes(s.name),
        ),
      ],
    }),
  );
  assert.deepEqual(
    reshaped.stages.map((s) => s.name),
    ["Discovery", "New", "Proposal", "Won", "Lost"],
  );
  assert.equal(reshaped.version, current.version + 1);
  assert.equal(
    (
      await call("PUT", url2(W, "pipelines", current.id), {
        name: "Stale",
        archivedAt: null,
        expectedVersion: current.version,
        stages: stagesOf(reshaped),
      })
    ).statusCode,
    409,
  );
  for (const stages of [
    [],
    [{ name: "Won", kind: "won" }],
    [
      { name: "A", kind: "open" },
      { name: "a", kind: "open" },
    ],
  ])
    assert.equal(
      (
        await call("PUT", url2(W, "pipelines", current.id), {
          name: "Bad",
          archivedAt: null,
          expectedVersion: reshaped.version,
          stages,
        })
      ).statusCode,
      400,
    );
  assert.equal(
    (
      await call("PUT", url2(W, "pipelines", current.id), {
        name: "x",
        archivedAt: null,
        expectedVersion: reshaped.version,
        stages: [
          ...stagesOf(reshaped),
          { id: randomUUID(), name: "Ghost", kind: "open" },
        ],
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await call("PUT", url2(W, "pipelines", current.id), {
        name: "x",
        archivedAt: new Date().toISOString(),
        expectedVersion: reshaped.version,
        stages: stagesOf(reshaped),
      })
    ).statusCode,
    409,
    "The last active pipeline cannot be archived",
  );
  const second = ok(
    await call("POST", url2(W, "pipelines"), { name: "Partners" }),
    201,
  );
  assert.equal(second.stages.length, 6);
  ok(
    await call("PUT", url2(W, "pipelines", current.id), {
      name: "Main pipeline",
      archivedAt: new Date().toISOString(),
      expectedVersion: reshaped.version,
      stages: stagesOf(reshaped),
    }),
  );
  assert.equal(ok(await call("GET", url2(W, "pipelines"))).items.length, 1);
  assert.equal(
    (
      await call(
        "PUT",
        url2(W, "pipelines", current.id),
        {
          name: "x",
          archivedAt: null,
          expectedVersion: 99,
          stages: stagesOf(reshaped),
        },
        cookieMember,
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (await call("GET", url2(W, "deals"), undefined, cookieA)).statusCode,
    400,
    "pipelineId is required",
  );
  console.log(
    "Deals/pipelines API integration passed: settings and currency, roles, seeded pipeline, deal CRUD with per-deal currency, owner membership, idempotent create, version conflicts, ordered moves, concurrent moves, archive filters, stage editing and isolation.",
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
