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

  const stageIds = ok(await call("GET", url2(W, "pipelines"))).items[0].stages;
  const stage = (name) => stageIds.find((s) => s.name === name).id;
  const dealBody = (extra = {}) => ({
    title: "Big deal",
    companyId: null,
    contactId: null,
    ownerId: a.user_id,
    amountMinor: 1000,
    notes: "",
    stageId: stage("New"),
    ...extra,
  });
  const localDate = (zone, offsetDays = 0) => {
    const now = new Date(Date.now() + offsetDays * 86_400_000);
    return new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(now);
  };

  // Settings: time zone and close reasons.
  assert.equal(
    (
      await call("PATCH", url2(W, "settings"), {
        name: "A",
        defaultCurrency: "USD",
        timeZone: "Mars/Base",
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await call(
        "PATCH",
        url2(W, "settings"),
        { name: "A", defaultCurrency: "USD", timeZone: "UTC" },
        cookieMember,
      )
    ).statusCode,
    403,
  );
  const configured = ok(
    await call("PATCH", url2(W, "settings"), {
      name: "A",
      defaultCurrency: "USD",
      timeZone: "Pacific/Kiritimati",
      closeReasons: ["Price", "Timing"],
    }),
  );
  assert.equal(configured.timeZone, "Pacific/Kiritimati");
  assert.deepEqual(configured.closeReasons, ["Price", "Timing"]);
  assert.equal(
    (
      await call("PATCH", url2(W, "settings"), {
        name: "A",
        defaultCurrency: "USD",
        closeReasons: ["x", "x"],
      })
    ).statusCode,
    400,
    "duplicate reasons",
  );

  // A company, contact and deal to attach things to.
  const company = ok(
    await call("POST", url2(W, "companies"), {
      name: "Acme Rockets",
      domain: "",
      industry: "",
      notes: "",
    }),
    201,
  );
  const contact = ok(
    await call("POST", url2(W, "contacts"), {
      name: "Wile Coyote",
      email: "wile@acme.test",
      phone: "",
      jobTitle: "",
      notes: "",
      companyId: company.id,
    }),
    201,
  );
  const deal = ok(
    await call(
      "POST",
      url2(W, "deals"),
      dealBody({ title: "Rocket order", companyId: company.id }),
    ),
    201,
  );
  assert.equal(deal.nextTask, null);

  // Tasks: buckets in the workspace's own zone (UTC+14 here).
  const task = (extra) => ({
    title: "Call",
    assigneeId: a.user_id,
    dueOn: null,
    dueTime: null,
    ...extra,
  });
  const zone = "Pacific/Kiritimati";
  const today = localDate(zone);
  const mk = async (extra, cookie) =>
    ok(await call("POST", url2(W, "tasks"), task(extra), cookie), 201);
  const overdue = await mk({
    title: "Overdue",
    dueOn: localDate(zone, -2),
    dealId: deal.id,
  });
  const dueToday = await mk({
    title: "Today",
    dueOn: today,
    contactId: contact.id,
  });
  const soon = await mk({ title: "Soon", dueOn: localDate(zone, 3) });
  const later = await mk({
    title: "Later",
    dueOn: localDate(zone, 30),
    companyId: company.id,
  });
  const undated = await mk({ title: "Undated" });
  assert.equal(overdue.bucket, "overdue");
  assert.equal(dueToday.bucket, "today");
  assert.equal(soon.bucket, "upcoming");
  assert.equal(later.bucket, "later");
  assert.equal(undated.bucket, "none");
  assert.equal(overdue.recordType, "deal");
  assert.equal(overdue.recordName, "Rocket order");
  const midnight = await mk({
    title: "Midnight",
    dueOn: today,
    dueTime: "00:00",
  });
  assert.ok(["overdue", "today"].includes(midnight.bucket));
  assert.equal(midnight.dueTime, "00:00");

  // Validation.
  for (const bad of [
    { title: "  " },
    { dueTime: "09:00" },
    { dueOn: "2026-13-40" },
    { dealId: deal.id, contactId: contact.id },
    { assigneeId: randomUUID() },
    { dealId: randomUUID() },
  ])
    assert.equal(
      (await call("POST", url2(W, "tasks"), task(bad))).statusCode,
      400,
      JSON.stringify(bad),
    );
  assert.equal(
    (await call("POST", url2(W, "tasks"), { ...task(), extra: 1 })).statusCode,
    400,
  );

  // Idempotent create.
  const requestId = randomUUID();
  const one = ok(
    await call("POST", url2(W, "tasks"), task({ title: "Once", requestId })),
    201,
  );
  const two = ok(
    await call("POST", url2(W, "tasks"), task({ title: "Once", requestId })),
    201,
  );
  assert.equal(one.id, two.id);
  assert.equal(
    (
      await call(
        "POST",
        url2(W, "tasks"),
        task({ title: "Different", requestId }),
      )
    ).statusCode,
    409,
  );

  // Lists and filters.
  const mine = ok(
    await call("GET", url2(W, "tasks") + "?assignee=me&status=open"),
  ).items;
  assert.equal(mine[0].title, "Overdue", "earliest due date first");
  assert.ok(
    mine.slice(-2).every((t) => ["Undated", "Once"].includes(t.title)),
    "tasks without a date come last",
  );
  assert.equal(
    ok(await call("GET", url2(W, "tasks") + `?dealId=${deal.id}`)).items.length,
    1,
  );
  assert.equal(
    ok(
      await call(
        "GET",
        url2(W, "tasks") + "?assignee=me",
        undefined,
        cookieMember,
      ),
    ).items.length,
    0,
    "a member's own list does not include the owner's tasks",
  );
  assert.equal(
    (await call("GET", url2(W, "tasks") + "?status=bogus")).statusCode,
    400,
  );

  // Update, conflicts, reassign.
  const edited = ok(
    await call("PATCH", url2(W, "tasks", soon.id), {
      title: "Soon edited",
      assigneeId: member,
      dueOn: localDate(zone, 4),
      dueTime: "10:30",
      expectedVersion: soon.version,
    }),
  );
  assert.equal(edited.assigneeId, member);
  assert.equal(edited.dueTime, "10:30");
  assert.equal(edited.version, soon.version + 1);
  assert.equal(
    (
      await call("PATCH", url2(W, "tasks", soon.id), {
        title: "Stale",
        assigneeId: null,
        dueOn: null,
        dueTime: null,
        expectedVersion: soon.version,
      })
    ).statusCode,
    409,
  );
  assert.equal(
    (
      await call("PATCH", url2(W, "tasks", randomUUID()), {
        title: "x",
        assigneeId: null,
        dueOn: null,
        dueTime: null,
        expectedVersion: 1,
      })
    ).statusCode,
    404,
  );

  // Completing and reopening write timeline events on the linked record, once.
  const done = ok(
    await call("POST", url2(W, "tasks", overdue.id + "/complete")),
  );
  assert.ok(done.completedAt);
  assert.equal(done.bucket, "done");
  ok(await call("POST", url2(W, "tasks", overdue.id + "/complete")));
  ok(await call("POST", url2(W, "tasks", overdue.id + "/reopen")));
  const dealTimeline = ok(
    await call("GET", url2(W, "records/deal/" + deal.id + "/timeline")),
  );
  assert.deepEqual(
    dealTimeline.items.map((item) => item.kind),
    ["task_reopened", "task_completed", "task_created", "created"],
  );
  const pipelineId = (
    await admin.query(
      "select pipeline_id from public.pipeline_stages where id = $1",
      [stage("New")],
    )
  ).rows[0].pipeline_id;
  assert.equal(
    ok(
      await call("GET", url2(W, "deals") + `?pipelineId=${pipelineId}`),
    ).items.find((d) => d.id === deal.id).nextTask.title,
    "Overdue",
  );

  // Archiving removes a task from lists without deleting it.
  assert.equal(
    (await call("DELETE", url2(W, "tasks", undated.id))).statusCode,
    204,
  );
  assert.equal(
    (await call("DELETE", url2(W, "tasks", undated.id))).statusCode,
    404,
  );
  assert.equal(
    (
      await admin.query(
        "select count(*)::int as n from public.tasks where id = $1",
        [undated.id],
      )
    ).rows[0].n,
    1,
  );

  // Notes, calls and meetings; history; pinning; permissions.
  const noteUrl = (type, id) => url2(W, `records/${type}/${id}/notes`);
  const note = ok(
    await call("POST", noteUrl("deal", deal.id), {
      kind: "call",
      body: "  Talked about pricing  ",
    }),
    201,
  );
  assert.equal(note.body, "Talked about pricing");
  assert.equal(note.authorName, "Owner A");
  assert.equal(
    (
      await call("POST", noteUrl("deal", deal.id), {
        kind: "note",
        body: "   ",
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (await call("POST", noteUrl("deal", deal.id), { kind: "email", body: "x" }))
      .statusCode,
    400,
  );
  assert.equal(
    (
      await call("POST", noteUrl("deal", randomUUID()), {
        kind: "note",
        body: "x",
      })
    ).statusCode,
    404,
  );
  assert.equal(
    (await call("POST", noteUrl("thing", deal.id), { kind: "note", body: "x" }))
      .statusCode,
    400,
  );
  const memberNote = ok(
    await call(
      "POST",
      noteUrl("deal", deal.id),
      { kind: "meeting", body: "Kickoff" },
      cookieMember,
    ),
    201,
  );
  assert.equal(
    (
      await call("PATCH", url2(W, "notes", memberNote.id), {
        body: "Owner edit",
      })
    ).statusCode,
    200,
    "owners and admins can edit any note",
  );
  assert.equal(
    (
      await call(
        "PATCH",
        url2(W, "notes", note.id),
        { body: "Hijack" },
        cookieMember,
      )
    ).statusCode,
    403,
    "members cannot edit others' notes",
  );
  assert.equal(
    ok(
      await call(
        "PATCH",
        url2(W, "notes", note.id),
        { pinned: true },
        cookieMember,
      ),
    ).pinned,
    true,
    "anyone can pin",
  );
  ok(
    await call("PATCH", url2(W, "notes", note.id), {
      body: "Talked about price",
    }),
  );
  const timeline = ok(
    await call("GET", url2(W, "records/deal/" + deal.id + "/timeline")),
  );
  assert.equal(timeline.pinned.length, 1);
  assert.equal(timeline.pinned[0].body, "Talked about price");
  assert.ok(timeline.pinned[0].editedAt);
  assert.ok(
    !timeline.items.some((item) => item.note?.id === note.id),
    "pinned notes are not repeated",
  );
  assert.ok(!timeline.items.some((item) => item.kind === "note_edited"));
  const history = await admin.query(
    "select payload from public.activities where kind = 'note_edited' order by seq",
  );
  assert.deepEqual(
    history.rows.map((row) => row.payload.previous),
    ["Kickoff", "Talked about pricing"],
  );
  assert.equal(
    ok(
      await call(
        "GET",
        url2(W, "records/deal/" + deal.id + "/timeline?filter=notes"),
      ),
    ).items.every((i) => i.kind === "note_added"),
    true,
  );
  assert.equal(
    ok(
      await call(
        "GET",
        url2(W, "records/deal/" + deal.id + "/timeline?filter=tasks"),
      ),
    ).items.every((i) => i.kind.startsWith("task_")),
    true,
  );

  // System events: stage moves, owner and amount changes, archive and restore.
  ok(
    await call("POST", url2(W, "deals", deal.id + "/move"), {
      stageId: stage("Won"),
      beforeId: null,
    }),
  );
  ok(
    await call("POST", url2(W, "deals", deal.id + "/move"), {
      stageId: stage("Won"),
      beforeId: null,
    }),
  );
  const updateDeal = async (extra) => {
    const latest = ok(await call("GET", url2(W, "deals", deal.id)));
    return ok(
      await call("PATCH", url2(W, "deals", deal.id), {
        title: latest.title,
        companyId: latest.companyId,
        contactId: latest.contactId,
        ownerId: latest.ownerId,
        amountMinor: latest.amountMinor,
        currency: latest.currency,
        expectedCloseOn: latest.expectedCloseOn,
        closeReason: latest.closeReason,
        notes: latest.notes,
        archivedAt: null,
        expectedVersion: latest.version,
        ...extra,
      }),
    );
  };
  const closed = await updateDeal({
    expectedCloseOn: "2027-03-01",
    closeReason: "Price",
    amountMinor: 2500,
    ownerId: member,
  });
  assert.equal(closed.expectedCloseOn, "2027-03-01");
  assert.equal(closed.closeReason, "Price");
  assert.equal(
    (
      await call("PATCH", url2(W, "deals", deal.id), {
        ...closed,
        closeReason: "x".repeat(201),
        expectedVersion: closed.version,
      })
    ).statusCode,
    400,
  );
  await updateDeal({ archivedAt: new Date().toISOString() });
  await updateDeal({ archivedAt: null });
  const events = ok(
    await call(
      "GET",
      url2(W, "records/deal/" + deal.id + "/timeline?filter=changes&limit=50"),
    ),
  ).items;
  assert.deepEqual(
    events.map((e) => e.kind),
    [
      "restored",
      "archived",
      "amount_changed",
      "owner_changed",
      "stage_changed",
      "created",
    ],
  );
  assert.deepEqual(events[4].payload, {
    from: "New",
    to: "Won",
    toKind: "won",
  });
  assert.deepEqual(events[3].payload, { from: "Owner A", to: "Test User" });
  assert.equal(events[3].actorName, "Owner A");
  assert.equal(events[2].payload.to, 2500);

  // Companies and contacts record creation and archiving.
  const companyEvents = ok(
    await call("GET", url2(W, "records/company/" + company.id + "/timeline")),
  ).items.map((e) => e.kind);
  assert.deepEqual(companyEvents, ["task_created", "created"]);
  const archivedContact = ok(
    await call("PATCH", url2(W, "contacts", contact.id), {
      name: contact.name,
      email: contact.email,
      phone: "",
      jobTitle: "",
      notes: "",
      companyId: company.id,
      archivedAt: new Date().toISOString(),
      expectedVersion: contact.version,
    }),
  );
  assert.ok(archivedContact.archivedAt);
  assert.equal(
    ok(
      await call("GET", url2(W, "records/contact/" + contact.id + "/timeline")),
    ).items[0].kind,
    "archived",
  );
  assert.equal(
    (
      await call(
        "GET",
        url2(W, "records/deal/" + deal.id + "/timeline?filter=none"),
      )
    ).statusCode,
    400,
  );

  // Timeline paging.
  const bulk = await call(
    "GET",
    url2(W, "records/deal/" + deal.id + "/timeline?limit=2"),
  );
  const page1 = ok(bulk);
  assert.equal(page1.items.length, 2);
  assert.ok(page1.nextCursor);
  const page2 = ok(
    await call(
      "GET",
      url2(
        W,
        "records/deal/" +
          deal.id +
          "/timeline?limit=50&after=" +
          page1.nextCursor,
      ),
    ),
  );
  assert.ok(page2.items.every((item) => item.seq < page1.nextCursor));
  assert.deepEqual(page2.pinned, [], "pinned notes only on the first page");

  // My day.
  const home = ok(await call("GET", url2(W, "home")));
  assert.equal(home.counts.today >= 1, true);
  assert.equal(typeof home.counts.overdue, "number");
  const memberHome = ok(
    await call("GET", url2(W, "home"), undefined, cookieMember),
  );
  assert.ok(memberHome.recent.length > 0, "teammates' changes appear");
  assert.ok(memberHome.recent.every((row) => row.actorName !== "Test User"));
  const lonely = ok(
    await call(
      "POST",
      url2(W, "deals"),
      dealBody({ title: "No task", ownerId: a.user_id }),
    ),
    201,
  );
  assert.ok(
    ok(await call("GET", url2(W, "home"))).dealsWithoutTask.some(
      (d) => d.id === lonely.id,
    ),
  );
  assert.ok(
    !ok(await call("GET", url2(W, "home"))).dealsWithoutTask.some(
      (d) => d.title === "Rocket order",
    ),
    "closed deals are not listed",
  );

  // Search.
  const search = async (q, cookie = cookieA, w = W) =>
    ok(
      await call(
        "GET",
        url2(w, "search") + "?q=" + encodeURIComponent(q),
        undefined,
        cookie,
      ),
    ).items;
  assert.deepEqual(
    (await search("rockets")).map((h) => h.type),
    ["company"],
  );
  const acme = await search("ACME");
  assert.ok(
    acme.some((h) => h.type === "company" && h.title === "Acme Rockets"),
  );
  assert.ok(
    !acme.some((h) => h.type === "contact"),
    "archived contacts are not found",
  );
  assert.ok(
    (await search("price")).some(
      (h) =>
        h.type === "note" && h.recordType === "deal" && h.recordId === deal.id,
    ),
  );
  assert.ok(
    (await search("overd")).some(
      (h) => h.type === "task" && h.recordId === deal.id,
    ),
  );
  assert.deepEqual(await search("%"), [], "wildcards are literal");
  assert.deepEqual(await search("zzzz-nothing"), []);
  assert.equal((await call("GET", url2(W, "search") + "?q=")).statusCode, 400);
  assert.deepEqual(
    await search("rock", cookieB, b.workspace_id),
    [],
    "no results across workspaces",
  );
  assert.equal(
    (await call("GET", url2(W, "search") + "?q=rock", undefined, cookieB))
      .statusCode,
    404,
  );
  assert.equal(
    (await call("GET", url2(W, "search") + "?q=rock", undefined, ""))
      .statusCode,
    401,
  );

  // Isolation: other workspaces and signed-out users reach nothing.
  for (const [method, path] of [
    ["GET", url2(W, "tasks")],
    ["GET", url2(W, "home")],
    ["GET", url2(W, "records/deal/" + deal.id + "/timeline")],
    ["POST", url2(W, "tasks")],
    ["POST", noteUrl("deal", deal.id)],
    ["PATCH", url2(W, "notes", note.id)],
    ["POST", url2(W, "tasks", overdue.id + "/complete")],
    ["DELETE", url2(W, "tasks", overdue.id)],
  ]) {
    assert.equal(
      (await call(method, path, {}, cookieB)).statusCode,
      404,
      `${method} ${path} as outsider`,
    );
    assert.equal(
      (await call(method, path, {}, "")).statusCode,
      401,
      `${method} ${path} signed out`,
    );
  }
  assert.equal(
    (
      await call(
        "GET",
        url2(b.workspace_id, "tasks") + `?dealId=${deal.id}`,
        undefined,
        cookieB,
      )
    ).statusCode,
    200,
  );
  assert.equal(
    ok(
      await call(
        "GET",
        url2(b.workspace_id, "tasks") + `?dealId=${deal.id}`,
        undefined,
        cookieB,
      ),
    ).items.length,
    0,
  );
  assert.equal(
    (
      await call(
        "POST",
        url2(b.workspace_id, "tasks"),
        task({ assigneeId: b.user_id, dealId: deal.id }),
        cookieB,
      )
    ).statusCode,
    400,
    "cannot attach a task to another workspace's record",
  );

  // Removing a member hands their tasks to the chosen person.
  const memberTask = await mk({ title: "Member task", assigneeId: member });
  ok(
    await call("POST", url2(W, `members/${member}/remove`), {
      reassignTo: a.user_id,
    }),
  );
  const handedOver = ok(
    await call("GET", url2(W, "tasks") + "?status=open&assignee=" + a.user_id),
  ).items;
  assert.ok(
    handedOver.some((t) => t.id === memberTask.id),
    "tasks follow the reassignment",
  );

  console.log(
    "Tasks, notes, timeline, My day and search integration passed: bucketed due dates in the workspace time zone, validation, idempotent create, conflicts, completion events, archive, notes with history and pinning, system events, paging, search and isolation.",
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
