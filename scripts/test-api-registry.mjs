import assert from "node:assert/strict";
import { z } from "zod";
import { startApiFixture } from "./api-fixture.mjs";
import { publicRoutes, allScopes } from "../server/dist/api/registry.js";

// Every public route is a real route, is declared sensibly and can be described as JSON schema.
const fx = await startApiFixture("registry");
try {
  const routes = publicRoutes();
  assert.ok(routes.length >= 30, `only ${routes.length} routes declared`);
  const ids = new Set();
  for (const route of routes) {
    assert.ok(!ids.has(route.id), `${route.id} twice`);
    ids.add(route.id);
    assert.ok(
      fx.app.hasRoute({ method: route.method, url: route.path }),
      `${route.id}: ${route.method} ${route.path} is not a route of the server`,
    );
    assert.ok(allScopes.includes(route.scope));
    for (const schema of [route.query, route.body, route.response])
      if (schema)
        z.toJSONSchema(schema, { io: "output", unrepresentable: "any" });
    // Path parameters in the route are all described.
    const params = [...route.path.matchAll(/:(\w+)/g)]
      .map((m) => m[1])
      .filter((name) => name !== "workspaceId");
    assert.deepEqual(
      params.sort(),
      Object.keys(route.params ?? {}).sort(),
      `${route.id}: describe every path parameter`,
    );
    if (route.method === "GET")
      assert.ok(!route.body, `${route.id}: GET with a body`);
    if (route.merge)
      assert.ok(
        routes.some((r) => r.id === route.merge.read),
        `${route.id}: merge reads ${route.merge.read}`,
      );
  }
  // A record can be created with just a name, and a single task can be read.
  const company = await fx.ok(
    "POST",
    "companies",
    { name: "Only a name" },
    "owner",
    201,
  );
  assert.equal(company.domain, "");
  const contact = await fx.ok(
    "POST",
    "contacts",
    { name: "Only a contact" },
    "owner",
    201,
  );
  assert.equal(contact.email, "");
  const task = await fx.ok("POST", "tasks", { title: "Read me" }, "owner", 201);
  assert.equal(
    (await fx.ok("GET", `tasks/${task.id}`, undefined, "owner")).title,
    "Read me",
  );
  console.log(
    `API registry passed: ${routes.length} public routes exist, have scopes, schemas and parameters.`,
  );
} finally {
  await fx.close();
}
