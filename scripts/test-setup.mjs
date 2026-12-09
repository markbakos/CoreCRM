import assert from "node:assert/strict";
import { startHarness } from "./browser-harness.mjs";

// Server-side rules of browser first-run setup, without a browser.
const harness = await startHarness({
  port: 43178,
  provision: false,
  setupCode: "open-sesame",
});
try {
  const { origin, admin } = harness;
  const call = (path, body) =>
    fetch(`${origin}${path}`, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", origin },
      body: body ? JSON.stringify(body) : undefined,
    });
  const valid = {
    workspace: "Fresh Co",
    name: "Founder",
    email: "Founder@Example.test",
    password: "twelve-chars-ok",
    currency: "EUR",
    template: "services",
    setupCode: "open-sesame",
  };

  const status = await (await call("/api/setup/status")).json();
  assert.deepEqual(status, { needsSetup: true, requiresSetupCode: true });

  assert.equal(
    (await call("/api/setup", { ...valid, setupCode: "wrong" })).status,
    403,
  );
  assert.equal(
    (await call("/api/setup", { ...valid, setupCode: undefined })).status,
    403,
  );
  assert.equal(
    (await call("/api/setup", { ...valid, password: "short" })).status,
    400,
  );
  assert.equal(
    (await call("/api/setup", { ...valid, currency: "ZZZ" })).status,
    400,
  );
  assert.equal(
    (await call("/api/setup", { ...valid, template: "nope" })).status,
    400,
  );
  assert.equal((await call("/api/setup", { ...valid, extra: 1 })).status, 400);
  assert.equal(
    (await admin.query("select count(*)::int n from public.auth_users")).rows[0]
      .n,
    0,
    "rejected requests create nothing",
  );

  // Two simultaneous attempts: exactly one wins.
  const [one, two] = await Promise.all([
    call("/api/setup", valid),
    call("/api/setup", { ...valid, email: "other@example.test" }),
  ]);
  assert.deepEqual([one.status, two.status].sort(), [201, 409]);
  const rows = (
    await admin.query(
      `select u.email, m.role, w.name, w.default_currency from public.workspace_members m
     join public.auth_users u on u.id = m.user_id join public.workspaces w on w.id = m.workspace_id`,
    )
  ).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].role, "owner");
  assert.equal(rows[0].default_currency, "EUR");
  assert.equal(rows[0].name, "Fresh Co");
  assert.equal(rows[0].email, rows[0].email.toLowerCase());
  const stages = (
    await admin.query(
      "select s.name, s.kind from public.pipeline_stages s order by position",
    )
  ).rows;
  assert.deepEqual(
    stages.map((s) => s.name),
    [
      "Enquiry",
      "Discovery call",
      "Quote sent",
      "Negotiation",
      "Booked",
      "Declined",
    ],
  );
  assert.deepEqual(stages.map((s) => s.kind).slice(-2), ["won", "lost"]);

  // Closed for good, and the owner can sign in.
  assert.deepEqual(await (await call("/api/setup/status")).json(), {
    needsSetup: false,
    requiresSetupCode: true,
  });
  const again = await call("/api/setup", {
    ...valid,
    email: "third@example.test",
  });
  assert.equal((await again.json()).error, "SETUP_CLOSED");
  // Either racer may have won; the winner's own password works.
  const login = await call("/api/auth/sign-in/email", {
    email: rows[0].email,
    password: valid.password,
  });
  assert.equal(login.status, 200);
  console.log(
    "Setup API integration passed: setup code, validation, race (one winner), owner/workspace/currency/template, permanent close and sign-in.",
  );
} finally {
  await harness.close();
}
