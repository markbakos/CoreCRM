import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { startApiFixture } from "./api-fixture.mjs";
import { verifyWebhook } from "../examples/webhook-receiver.mjs";

// The recipes in examples/ are run for real against the server, so the documentation cannot drift from it.
const run = promisify(execFile);
const fx = await startApiFixture("examples");
try {
  const base = await fx.app.listen({ port: 0, host: "127.0.0.1" });
  const scopes = ["companies:read", "companies:write"];
  const key = await fx.ok(
    "POST",
    "api-keys",
    { name: "Examples", scopes },
    "owner",
    201,
  );
  const env = {
    ...process.env,
    CRM_URL: base,
    CRM_WORKSPACE: fx.W,
    CRM_KEY: key.key,
  };

  const curl = (await run("bash", ["examples/curl.sh"], { env })).stdout;
  assert.match(curl, /"name":"Example Co"/);
  await run("bash", ["examples/curl.sh"], { env });
  const count = async (name) =>
    (
      await fx.admin.query(
        "select count(*)::int n from public.companies where name = $1",
        [name],
      )
    ).rows[0].n;
  assert.equal(
    await count("Example Co"),
    1,
    "running it twice adds one company",
  );

  for (const [command, args, name, text] of [
    [
      "node",
      ["examples/crm.mjs"],
      "Node Example Co",
      /Node Example Co: Software; \d+ companies in total/,
    ],
    [
      "python3",
      ["examples/crm.py"],
      "Python Example Co",
      /companies listed; added Python Example Co/,
    ],
  ]) {
    const out = (await run(command, args, { env })).stdout;
    assert.match(out, text);
    await run(command, args, { env });
    assert.equal(await count(name), 1, `${command} example is safe to repeat`);
  }

  // A wrong key is an error the recipes surface instead of hiding.
  await assert.rejects(
    run("node", ["examples/crm.mjs"], {
      env: { ...env, CRM_KEY: "crm_live_" + "x".repeat(43) },
    }),
    /401/,
  );

  // The receiver accepts what the server signs and refuses anything else.
  const body = JSON.stringify({ type: "created" });
  const t = Math.floor(Date.now() / 1000);
  const sign = (secret, at, text) =>
    `t=${at},v1=${createHmac("sha256", secret).update(`${at}.${text}`).digest("hex")}`;
  assert.equal(verifyWebhook(body, sign("s3cret", t, body), "s3cret"), true);
  assert.equal(
    verifyWebhook(body + " ", sign("s3cret", t, body), "s3cret"),
    false,
    "changed body",
  );
  assert.equal(
    verifyWebhook(body, sign("other", t, body), "s3cret"),
    false,
    "wrong secret",
  );
  assert.equal(
    verifyWebhook(body, sign("s3cret", t - 3600, body), "s3cret"),
    false,
    "old message",
  );
  assert.equal(verifyWebhook(body, "garbage", "s3cret"), false);
  assert.equal(verifyWebhook(body, undefined, "s3cret"), false);

  console.log(
    "Examples passed: curl, Node and Python recipes run against the server and are safe to repeat; the webhook receiver checks signatures, tampering and age.",
  );
} finally {
  await fx.close();
}
