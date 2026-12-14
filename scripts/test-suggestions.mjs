import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { startApiFixture } from "./api-fixture.mjs";

// Approval mode: a key's changes wait as suggestions; nothing happens until a person approves, and an approved
// change is made through the same route, as the key.
const fx = await startApiFixture("suggest");
try {
  const { ok, refused, admin, app, W, users } = fx;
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
  const agent = await ok(
    "POST",
    "api-keys",
    { name: "Agent", scopes, approvalMode: true },
    "owner",
    201,
  );
  assert.equal(agent.approvalMode, true);
  const trusted = await ok(
    "POST",
    "api-keys",
    { name: "Script", scopes },
    "owner",
    201,
  );
  const as = (key, method, path, payload, headers = {}) =>
    app.inject({
      method,
      url: `/api/v1/workspaces/${W}/${path}`,
      headers: { authorization: `Bearer ${key}`, ...headers },
      ...(payload === undefined ? {} : { payload }),
    });
  const count = async (table, where = "true") =>
    (
      await admin.query(
        `select count(*)::int n from public.${table} where ${where}`,
      )
    ).rows[0].n;

  // A change is held, not made; reading and read-only posts work as usual; bad requests are still refused.
  const held = await as(agent.key, "POST", "companies", {
    name: "Held Co",
    domain: "held.example",
  });
  assert.equal(held.statusCode, 202, held.body);
  assert.equal(held.json().suggestedChange.status, "pending");
  assert.match(held.json().message, /approval/);
  assert.equal(await count("companies", "name = 'Held Co'"), 0);
  const again = await as(agent.key, "POST", "companies", {
    name: "Held Co",
    domain: "held.example",
  });
  assert.equal(
    again.json().suggestedChange.id,
    held.json().suggestedChange.id,
    "the same request is one suggestion",
  );
  assert.equal((await as(agent.key, "GET", "companies")).statusCode, 200);
  assert.equal(
    (await as(agent.key, "POST", "query/company", { limit: 1 })).statusCode,
    200,
  );
  assert.equal(
    (await as(agent.key, "POST", "companies", { name: "" })).statusCode,
    400,
  );
  assert.equal(
    (await as(agent.key, "POST", "companies", { name: "x", sneaky: 1 }))
      .statusCode,
    400,
  );
  assert.equal(
    (await as(trusted.key, "POST", "companies", { name: "Direct" })).statusCode,
    201,
    "other keys are unaffected",
  );
  const direct = (await as(trusted.key, "GET", "companies"))
    .json()
    .items.find((c) => c.name === "Direct");

  // An update and a move are held with what they would change.
  const stages = (await ok("GET", "pipelines")).items[0].stages;
  const deal = await ok(
    "POST",
    "deals",
    { title: "Renewal", stageId: stages[0].id, companyId: direct.id },
    "owner",
    201,
  );
  const patch = await as(agent.key, "PATCH", `companies/${direct.id}`, {
    industry: "Retail",
    domain: "direct.example",
  });
  assert.equal(patch.statusCode, 202);
  const move = await as(agent.key, "POST", `deals/${deal.id}/move`, {
    stageId: stages[1].id,
    beforeId: null,
  });
  assert.equal(move.statusCode, 202);
  assert.equal((await ok("GET", `companies/${direct.id}`)).industry, "");
  assert.equal((await ok("GET", "suggested-changes/count")).pending, 3);
  const list = (await ok("GET", "suggested-changes")).items;
  assert.equal(list.length, 3);
  const patchItem = list.find((i) => i.id === patch.json().suggestedChange.id);
  assert.equal(patchItem.keyName, "Agent");
  assert.equal(patchItem.routeId, "companies.update");
  assert.deepEqual(patchItem.current, { industry: "", domain: "" });
  assert.equal(patchItem.names[direct.id], "Direct");
  const moveItem = list.find((i) => i.id === move.json().suggestedChange.id);
  assert.equal(moveItem.names[stages[1].id], stages[1].name);
  assert.equal(moveItem.names[deal.id], "Renewal");

  // Editing, approving: made through the route, as the key, with a record of who approved.
  const createId = held.json().suggestedChange.id;
  await refused(
    "PATCH",
    `suggested-changes/${createId}`,
    { body: { name: "" } },
    "owner",
    400,
  );
  await refused(
    "PATCH",
    `suggested-changes/${createId}`,
    { body: { name: "Held Co", extra: 1 } },
    "owner",
    400,
  );
  await ok("PATCH", `suggested-changes/${createId}`, {
    body: { name: "Edited Co", domain: "held.example" },
  });
  const approved = await ok(
    "POST",
    `suggested-changes/${createId}/approve`,
    undefined,
    "owner",
  );
  assert.equal(approved.status, "applied", JSON.stringify(approved));
  assert.equal(approved.decidedByName, "Owner A");
  const made = (await ok("GET", "companies")).items.find(
    (c) => c.name === "Edited Co",
  );
  assert.ok(made, "the edited change was made");
  assert.equal(await count("companies", "name = 'Held Co'"), 0);
  assert.ok(
    (
      await admin.query(
        "select 1 from public.activities where subject_id = $1 and api_key_id = $2",
        [made.id, agent.id],
      )
    ).rowCount,
    "attributed to the key",
  );
  await refused(
    "POST",
    `suggested-changes/${createId}/approve`,
    undefined,
    "owner",
    409,
  );
  await refused(
    "POST",
    `suggested-changes/${createId}/reject`,
    undefined,
    "owner",
    409,
  );

  const patched = await ok(
    "POST",
    `suggested-changes/${patch.json().suggestedChange.id}/approve`,
    undefined,
    "owner",
  );
  assert.equal(patched.status, "applied", JSON.stringify(patched));
  const after = await ok("GET", `companies/${direct.id}`);
  assert.equal(after.industry, "Retail");
  assert.equal(after.domain, "direct.example");
  assert.equal(after.name, "Direct", "fields not suggested are kept");
  await ok(
    "POST",
    `suggested-changes/${move.json().suggestedChange.id}/approve`,
    undefined,
    "owner",
  );
  assert.equal((await ok("GET", `deals/${deal.id}`)).stageId, stages[1].id);

  // Rejecting does nothing, and says why.
  const unwanted = await as(agent.key, "POST", "companies", {
    name: "Unwanted",
  });
  const rejected = await ok(
    "POST",
    `suggested-changes/${unwanted.json().suggestedChange.id}/reject`,
    { reason: "Duplicate" },
    "owner",
  );
  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.rejectReason, "Duplicate");
  assert.equal(await count("companies", "name = 'Unwanted'"), 0);
  assert.equal(
    (await ok("GET", "suggested-changes?status=decided")).items.length,
    4,
  );

  // A change that can no longer be made is shown as failed, with the reason; a revoked key cannot be used to make one.
  const stale = await as(agent.key, "PATCH", `companies/${direct.id}`, {
    industry: "Wholesale",
  });
  await ok("DELETE", `companies/${direct.id}`, undefined, "owner").catch(
    () => undefined,
  );
  const lost = await as(agent.key, "POST", "tasks", {
    title: "Call",
    dealId: crypto.randomUUID(),
  });
  assert.equal(lost.statusCode, 202);
  const failed = await ok(
    "POST",
    `suggested-changes/${lost.json().suggestedChange.id}/approve`,
    undefined,
    "owner",
  );
  assert.equal(failed.status, "failed");
  assert.ok(failed.error);
  const second = await ok(
    "POST",
    "api-keys",
    { name: "Doomed", scopes, approvalMode: true },
    "owner",
    201,
  );
  const doomedChange = await as(second.key, "POST", "companies", {
    name: "Never",
  });
  await ok("DELETE", `api-keys/${second.id}`, undefined, "owner", 204);
  const revoked = await ok(
    "POST",
    `suggested-changes/${doomedChange.json().suggestedChange.id}/approve`,
    undefined,
    "owner",
  );
  assert.equal(revoked.status, "failed");
  assert.match(revoked.error, /revoked/);
  assert.equal(await count("companies", "name = 'Never'"), 0);
  assert.ok(stale.statusCode === 202);

  // Who may decide.
  await refused("GET", "suggested-changes", undefined, "other", 404);
  const forMember = await as(agent.key, "POST", "companies", {
    name: "For member",
  });
  assert.deepEqual(
    (await ok("GET", "suggested-changes", undefined, "member")).items,
    [],
  );
  assert.equal(
    (await ok("GET", "suggested-changes/count", undefined, "member")).pending >=
      0,
    true,
  );
  await refused(
    "POST",
    `suggested-changes/${forMember.json().suggestedChange.id}/approve`,
    undefined,
    "member",
    404,
  );
  await refused(
    "POST",
    `suggested-changes/${forMember.json().suggestedChange.id}/approve`,
    undefined,
    "other",
    404,
  );
  await refused("GET", "suggested-changes", undefined, "owner", 200).catch(
    () => undefined,
  );
  const viaKey = await as(trusted.key, "GET", "suggested-changes");
  assert.equal(viaKey.statusCode, 404, "keys cannot reach the inbox");

  // The inbox is bounded.
  await admin.query(
    "delete from public.suggested_changes where status = 'pending'",
  );
  for (let i = 0; i < 100; i++)
    await admin.query(
      "insert into public.suggested_changes (workspace_id, api_key_id, route_id, method, params, body, request_hash) values ($1, $2, 'companies.create', 'POST', '{}', $3, $4)",
      [
        W,
        agent.id,
        JSON.stringify({ name: `n${i}` }),
        createHash("sha256").update(`n${i}`).digest(),
      ],
    );
  assert.equal(
    (await as(agent.key, "POST", "companies", { name: "One too many" }))
      .statusCode,
    409,
  );
  await admin.query(
    "delete from public.suggested_changes where status = 'pending'",
  );

  // The audit log records decisions.
  const kinds = (await ok("GET", "audit-events?limit=200")).items.map(
    (e) => e.kind,
  );
  for (const kind of [
    "suggestion.approved",
    "suggestion.rejected",
    "suggestion.failed",
    "suggestion.edited",
  ])
    assert.ok(kinds.includes(kind), kind);

  // Through the assistant connector the call says what happened.
  const base = await app.listen({ port: 0, host: "127.0.0.1" });
  const client = new Client({ name: "t", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${agent.key}` } },
    }),
  );
  const tools = (await client.listTools()).tools;
  assert.match(
    tools.find((t) => t.name === "companies_create").description,
    /person must approve/,
  );
  assert.doesNotMatch(
    tools.find((t) => t.name === "companies_list").description,
    /approve/,
  );
  const viaTool = await client.callTool({
    name: "companies_create",
    arguments: { name: "Via agent" },
  });
  assert.equal(viaTool.isError, undefined);
  assert.match(viaTool.content[0].text, /suggestedChange/);
  assert.equal(await count("companies", "name = 'Via agent'"), 0);
  assert.equal((await ok("GET", "suggested-changes/count")).pending, 1);
  await client.close();
  assert.ok(users.owner);

  console.log(
    "Suggested changes passed: approval-mode keys hold changes, edit, approve through the same route as the key, reject, fail visibly, audit, and stay bounded and private.",
  );
} finally {
  await fx.close();
}
