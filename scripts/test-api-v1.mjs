import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";

// The public API as a client sees it: every resource through /api/v1 with a key, partial updates, versions,
// field selection and safe retries. A response that does not match its declaration comes back as a 500, so any
// drift between the code and the registry fails here.
const fx = await startApiFixture("apiv1");
try {
  const { ok, app, W, admin, users, stage } = fx;
  const scopes = [
    "companies",
    "contacts",
    "deals",
    "tasks",
    "notes",
    "tags",
    "pipelines",
    "fields",
    "views",
    "activities",
  ].flatMap((r) => [`${r}:read`, `${r}:write`]);
  const { key } = await ok(
    "POST",
    "api-keys",
    { name: "v1", scopes },
    "owner",
    201,
  );
  const call = (method, path, payload, headers = {}) =>
    app.inject({
      method,
      url: `/api/v1/workspaces/${W}/${path}`,
      headers: { authorization: `Bearer ${key}`, ...headers },
      ...(payload === undefined ? {} : { payload }),
    });
  const good = async (method, path, payload, status = 200, headers) => {
    const response = await call(method, path, payload, headers);
    assert.equal(
      response.statusCode,
      status,
      `${method} ${path}: ${response.body}`,
    );
    return response.statusCode === 204 ? null : response.json();
  };
  const bad = async (method, path, payload, status, headers) => {
    const response = await call(method, path, payload, headers);
    assert.equal(
      response.statusCode,
      status,
      `${method} ${path}: ${response.body}`,
    );
    return response;
  };

  // Companies: create with a name, read with an ETag, change one field, versions guard writes.
  const created = await call("POST", "companies", {
    name: "Acme",
    domain: "acme.example",
  });
  assert.equal(created.statusCode, 201);
  assert.equal(created.headers.etag, '"1"');
  const company = created.json();
  assert.equal(company.industry, "");
  const patched = await call("PATCH", `companies/${company.id}`, {
    industry: "Retail",
  });
  assert.equal(patched.statusCode, 200, patched.body);
  assert.equal(patched.json().industry, "Retail");
  assert.equal(
    patched.json().domain,
    "acme.example",
    "fields not sent are kept",
  );
  assert.equal(patched.json().version, 2);
  assert.equal(patched.headers.etag, '"2"');
  await bad("PATCH", `companies/${company.id}`, { industry: "Old" }, 409, {
    "if-match": '"1"',
  });
  await bad(
    "PATCH",
    `companies/${company.id}`,
    { industry: "Old", expectedVersion: 1 },
    409,
  );
  const matched = await call(
    "PATCH",
    `companies/${company.id}`,
    { notes: "Hi" },
    { "if-match": '"2"' },
  );
  assert.equal(matched.statusCode, 200);
  await bad("PATCH", `companies/${company.id}`, { nonsense: 1 }, 400);
  await bad("PATCH", `companies/${company.id}`, [1], 400);
  await bad("PATCH", `companies/${randomId()}`, { notes: "x" }, 404);
  // Archive and restore are updates too.
  const archived = await good("PATCH", `companies/${company.id}`, {
    archivedAt: new Date().toISOString(),
  });
  assert.ok(archived.archivedAt);
  assert.equal((await good("GET", "companies")).items.length, 0);
  assert.equal(
    (await good("GET", "companies?archived=include")).items.length,
    1,
  );
  await good("PATCH", `companies/${company.id}`, { archivedAt: null });

  // Field selection.
  const slim = await good("GET", `companies/${company.id}?fields=id,name`);
  assert.deepEqual(Object.keys(slim).sort(), ["id", "name"]);
  const slimList = await good("GET", "companies?fields=name");
  assert.deepEqual(Object.keys(slimList.items[0]), ["name"]);
  assert.equal(slimList.total, 1);
  await bad("GET", "companies?fields=name,secret", undefined, 400);

  // Contacts link to companies.
  const contact = await good(
    "POST",
    "contacts",
    { name: "Ann Lee", email: "ann@acme.example", companyId: company.id },
    201,
  );
  assert.equal(contact.companyName, "Acme");
  const moved = await good("PATCH", `contacts/${contact.id}`, {
    jobTitle: "Buyer",
  });
  assert.equal(moved.jobTitle, "Buyer");
  assert.equal(moved.email, "ann@acme.example");
  assert.equal(moved.companyId, company.id);
  await good("PATCH", `contacts/${contact.id}`, { companyId: null });

  // Pipelines, deals and moving a deal.
  const pipelines = await good("GET", "pipelines");
  const pipeline = pipelines.items[0];
  const deal = await good(
    "POST",
    "deals",
    {
      title: "Renewal",
      stageId: stage("New"),
      companyId: company.id,
      amountMinor: 100000,
    },
    201,
  );
  assert.equal(deal.pipelineId, pipeline.id);
  const priced = await good("PATCH", `deals/${deal.id}`, {
    amountMinor: 250000,
  });
  assert.equal(priced.amountMinor, 250000);
  assert.equal(priced.title, "Renewal");
  const advanced = await good("POST", `deals/${deal.id}/move`, {
    stageId: stage("Qualified"),
    beforeId: null,
  });
  assert.equal(advanced.stageId, stage("Qualified"));
  const listed = await good("GET", `deals?pipelineId=${pipeline.id}`);
  assert.equal(listed.items.length, 1);
  assert.equal(listed.truncated, false);
  await bad("GET", "deals", undefined, 400);

  // Tasks through their whole life.
  const task = await good(
    "POST",
    "tasks",
    { title: "Send quote", dueOn: "2030-01-15", dealId: deal.id },
    201,
  );
  assert.equal(task.recordType, "deal");
  assert.equal((await good("GET", `tasks/${task.id}`)).title, "Send quote");
  const retitled = await good("PATCH", `tasks/${task.id}`, {
    dueTime: "10:30",
    remindBeforeMinutes: 60,
  });
  assert.equal(retitled.dueTime, "10:30");
  assert.equal(retitled.dueOn, "2030-01-15");
  assert.equal(retitled.remindBeforeMinutes, 60);
  const rescheduled = await good("POST", `tasks/${task.id}/reschedule`, {
    dueOn: "2030-01-20",
    dueTime: null,
    expectedVersion: retitled.version,
  });
  assert.equal(rescheduled.dueOn, "2030-01-20");
  assert.equal(rescheduled.remindBeforeMinutes, 60);
  const snoozed = await good("POST", `tasks/${task.id}/snooze`, {
    until: new Date(Date.now() + 36e5).toISOString(),
  });
  assert.ok(snoozed.snoozedUntil);
  assert.ok((await good("POST", `tasks/${task.id}/complete`)).completedAt);
  assert.equal(
    (await good("POST", `tasks/${task.id}/reopen`)).completedAt,
    null,
  );
  assert.equal((await good("GET", `tasks?dealId=${deal.id}`)).items.length, 1);
  await good("DELETE", `tasks/${task.id}`, undefined, 204);
  assert.equal((await good("GET", `tasks?dealId=${deal.id}`)).items.length, 0);

  // Notes, mentions, timeline, tags, reference data.
  const note = await good(
    "POST",
    `records/deal/${deal.id}/notes`,
    { kind: "call", body: "Spoke to the buyer", mentions: [users.member] },
    201,
  );
  assert.deepEqual(note.mentions, [users.member]);
  assert.equal(
    (await good("PATCH", `notes/${note.id}`, { pinned: true })).pinned,
    true,
  );
  const timeline = await good("GET", `records/deal/${deal.id}/timeline`);
  assert.equal(timeline.pinned.length, 1);
  assert.ok(timeline.items.length >= 2);
  assert.ok(
    (
      await admin.query(
        "select 1 from public.activities where subject_id = $1 and api_key_id is not null",
        [deal.id],
      )
    ).rowCount,
    "deal changes are attributed to the key",
  );
  const tag = await good("POST", "tags", { name: "VIP", color: "purple" }, 201);
  const tagged = await good("PUT", `records/company/${company.id}/tags`, {
    tagIds: [tag.id],
  });
  assert.equal(tagged.items[0].name, "VIP");
  assert.equal((await good("GET", "tags")).items[0].uses, 1);
  assert.ok(Array.isArray((await good("GET", "custom-fields")).items));
  assert.ok(Array.isArray((await good("GET", "views")).items));

  // Whoami, My day, calendar, search and the general query.
  const me = await good("GET", "whoami");
  assert.equal(me.person.id, users.owner);
  assert.equal(me.key.name, "v1");
  assert.equal(me.workspace.id, W);
  assert.ok((await good("GET", "home")).counts);
  const week = await good(
    "GET",
    "calendar?from=2030-01-01&to=2030-01-31&who=all",
  );
  assert.ok(Array.isArray(week.tasks) && Array.isArray(week.deals));
  const found = await good("GET", "search?q=acme");
  assert.ok(found.items.some((hit) => hit.type === "company"));
  const fieldList = await good("GET", "query/company/fields");
  assert.ok(fieldList.items.some((f) => f.key === "name"));
  const queried = await good("POST", "query/company", {
    filter: { field: "name", op: "contains", value: "acm" },
    limit: 5,
  });
  assert.equal(queried.items[0].name, "Acme");
  assert.equal(
    (await good("POST", "query/deal", { limit: 5 })).items[0].title,
    "Renewal",
  );
  await bad("POST", "query/spaceship", {}, 400);
  // A key without the record's read scope cannot query it, even though it can query another kind.
  const narrow = await ok(
    "POST",
    "api-keys",
    { name: "narrow", scopes: ["companies:read"] },
    "owner",
    201,
  );
  const asNarrow = (path, payload) =>
    app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${W}/${path}`,
      headers: { authorization: `Bearer ${narrow.key}` },
      payload,
    });
  assert.equal((await asNarrow("query/company", {})).statusCode, 200);
  assert.equal((await asNarrow("query/contact", {})).statusCode, 403);
  assert.equal((await asNarrow("query/deal", {})).statusCode, 403);
  assert.equal(
    (
      await app.inject({
        method: "GET",
        url: `/api/v1/workspaces/${W}/search?q=a`,
        headers: { authorization: `Bearer ${narrow.key}` },
      })
    ).statusCode,
    403,
    "search needs every kind of record it returns",
  );

  // The description and the reference page are public and hold no data.
  const spec = await app.inject({ method: "GET", url: "/api/v1/openapi.json" });
  assert.equal(spec.statusCode, 200);
  assert.equal(spec.json().openapi, "3.1.0");
  assert.ok(
    spec.json().paths["/workspaces/{workspaceId}/deals/{dealId}/move"].post,
  );
  const page = await app.inject({ method: "GET", url: "/api/v1/docs" });
  assert.equal(page.statusCode, 200);
  assert.match(page.headers["content-type"], /text\/html/);
  assert.match(page.body, /deals\.move/);
  assert.ok(!page.body.includes(key), "the page never contains a key");

  // Retries: the same Idempotency-Key gives the same answer once; a different request under it is refused.
  const first = await call(
    "POST",
    "companies",
    { name: "Once" },
    { "idempotency-key": "order-1" },
  );
  assert.equal(first.statusCode, 201);
  const second = await call(
    "POST",
    "companies",
    { name: "Once" },
    { "idempotency-key": "order-1" },
  );
  assert.equal(second.statusCode, 201);
  assert.equal(second.json().id, first.json().id);
  assert.equal(second.headers["idempotent-replayed"], "true");
  assert.equal(first.headers["idempotent-replayed"], undefined);
  await bad("POST", "companies", { name: "Different" }, 422, {
    "idempotency-key": "order-1",
  });
  const race = await Promise.all(
    [1, 2, 3].map(() =>
      call(
        "POST",
        "companies",
        { name: "Raced" },
        { "idempotency-key": "race" },
      ),
    ),
  );
  assert.deepEqual(
    race.map((r) => r.statusCode),
    [201, 201, 201],
  );
  assert.equal(new Set(race.map((r) => r.json().id)).size, 1);
  assert.equal(
    (
      await admin.query(
        "select count(*)::int as n from public.companies where name = 'Raced'",
      )
    ).rows[0].n,
    1,
  );
  // A failed request keeps nothing, so the caller can fix it and retry with the same key.
  await bad("POST", "companies", { name: "" }, 400, {
    "idempotency-key": "fix-me",
  });
  assert.equal(
    (
      await call(
        "POST",
        "companies",
        { name: "Fixed" },
        { "idempotency-key": "fix-me" },
      )
    ).statusCode,
    201,
  );
  await bad("POST", "companies", { name: "x" }, 400, {
    "idempotency-key": "bad key with spaces",
  });
  // Keys are separate per API key.
  const other = await ok(
    "POST",
    "api-keys",
    { name: "other", scopes },
    "owner",
    201,
  );
  const theirs = await app.inject({
    method: "POST",
    url: `/api/v1/workspaces/${W}/companies`,
    headers: {
      authorization: `Bearer ${other.key}`,
      "idempotency-key": "order-1",
    },
    payload: { name: "Different" },
  });
  assert.equal(theirs.statusCode, 201);

  console.log(
    "API v1 passed: companies, contacts, deals, tasks, notes, tags and reference data through a key; partial updates, ETag and If-Match, field selection, attribution and Idempotency-Key including a race.",
  );
} finally {
  await fx.close();
}
function randomId() {
  return crypto.randomUUID();
}
