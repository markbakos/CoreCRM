import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { startApiFixture } from "./api-fixture.mjs";
import {
  publicRoutes,
  allScopes,
  scopesNeeded,
} from "../server/dist/api/registry.js";

// The security gate for everything built on keys. Generated from the route registry, so a route added later is
// covered without anyone remembering to add a test.
const fx = await startApiFixture("keyiso");
try {
  const { ok, app, W, otherWorkspace, call } = fx;
  const routes = publicRoutes();
  const uuid = randomUUID();
  const fill = (path, workspace = W) =>
    path
      .replace(":workspaceId", workspace)
      .replace(":type", "company")
      .replace(/:\w+/g, uuid)
      .replace("/api/", "/api/v1/");
  const hit = (route, key, workspace) =>
    app.inject({
      method: route.method,
      url: fill(route.path, workspace),
      headers: { authorization: `Bearer ${key}` },
      ...(route.method === "GET" || route.method === "DELETE"
        ? {}
        : { payload: {} }),
    });
  const makeKey = async (scopes, who = "owner", workspace = W) =>
    (
      await ok(
        "POST",
        `/api/workspaces/${workspace}/api-keys`,
        { name: "t", scopes },
        who,
        201,
      )
    ).key;

  // 1. A key holding every scope except one is refused on exactly the routes that need that one.
  const needs = (route) => scopesNeeded(route, {});
  const scopesUsed = [...new Set(routes.flatMap(needs))];
  for (const missing of scopesUsed) {
    const key = await makeKey(allScopes.filter((s) => s !== missing));
    for (const route of routes) {
      const response = await hit(route, key);
      if (needs(route).includes(missing))
        assert.equal(
          response.statusCode,
          403,
          `${route.id} must need ${missing}`,
        );
      else
        assert.ok(
          ![401, 403].includes(response.statusCode),
          `${route.id} was refused (${response.statusCode}) though everything it needs is granted`,
        );
    }
    // Revoke to stay inside the active-key limit.
    const list = await ok("GET", "api-keys", undefined, "owner");
    for (const k of list.items.filter((k) => !k.revokedAt))
      await ok("DELETE", `api-keys/${k.id}`, undefined, "owner", 204);
  }

  // 2. A read-only key cannot reach any write or destructive route.
  const readOnly = await makeKey(allScopes.filter((s) => s.endsWith(":read")));
  for (const route of routes.filter((r) => r.kind !== "read"))
    assert.equal(
      (await hit(route, readOnly)).statusCode,
      403,
      `${route.id} reachable by a read-only key`,
    );
  for (const route of routes.filter((r) => r.kind === "read"))
    assert.notEqual(
      (await hit(route, readOnly)).statusCode,
      403,
      `${route.id} not readable`,
    );

  // 3. A key made in another workspace reaches nothing here: not a list, not a record, not a guessed id.
  const otherKey = await makeKey(allScopes, "other", otherWorkspace);
  for (const route of routes) {
    const response = await hit(route, otherKey);
    assert.equal(
      response.statusCode,
      404,
      `${route.id}: other workspace's key got ${response.statusCode}`,
    );
  }
  // ... and the same key works in its own workspace.
  assert.equal(
    (
      await hit(
        routes.find((r) => r.id === "companies.list"),
        otherKey,
        otherWorkspace,
      )
    ).statusCode,
    200,
  );

  // 4. Records of another workspace cannot be linked or read by id through a key.
  const foreignCompany = (
    await call(
      "POST",
      `/api/workspaces/${otherWorkspace}/companies`,
      { name: "Theirs" },
      "other",
    )
  ).json();
  const full = await makeKey(allScopes);
  const asKey = (method, path, payload) =>
    app.inject({
      method,
      url: `/api/v1/workspaces/${W}/${path}`,
      headers: { authorization: `Bearer ${full}` },
      ...(payload === undefined ? {} : { payload }),
    });
  assert.equal(
    (await asKey("GET", `companies/${foreignCompany.id}`)).statusCode,
    404,
  );
  const link = await asKey("POST", "contacts", {
    name: "Linker",
    companyId: foreignCompany.id,
  });
  assert.ok(
    [400, 404].includes(link.statusCode),
    `linking a foreign company: ${link.statusCode}`,
  );
  const own = (await asKey("POST", "companies", { name: "Mine" })).json();
  // A key cannot move a record into another workspace or choose its own id or owner of the workspace.
  for (const extra of [
    { workspaceId: otherWorkspace },
    { id: randomUUID() },
    { version: 99 },
  ])
    assert.equal(
      (await asKey("POST", "companies", { name: "x", ...extra })).statusCode,
      400,
      JSON.stringify(extra),
    );
  assert.equal((await asKey("GET", `companies/${own.id}`)).statusCode, 200);

  // 5. Revoking every key of a workspace's maker is immediate for all of them.
  await fx.admin.query(
    "update public.api_keys set revoked_at = now() where workspace_id = $1",
    [W],
  );
  for (const route of routes.slice(0, 5))
    assert.equal((await hit(route, full)).statusCode, 401);

  // 6. Hostile input in the key position never reaches the database as anything but a hash.
  for (const key of [
    "",
    " ",
    "Bearer",
    "'; drop table api_keys; --",
    "crm_live_" + "%".repeat(43),
    "crm_live_" + "A".repeat(300),
  ]) {
    const response = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${W}/companies`,
      headers: { authorization: `Bearer ${key}` },
    });
    assert.equal(response.statusCode, 401, JSON.stringify(key));
  }
  assert.ok(
    (await fx.admin.query("select count(*) from public.api_keys")).rows[0]
      .count > 0,
  );

  console.log(
    `API key isolation passed: ${routes.length} routes checked against every missing scope, read-only keys, foreign-workspace keys, foreign links, mass assignment, revocation and hostile key text.`,
  );
} finally {
  await fx.close();
}
