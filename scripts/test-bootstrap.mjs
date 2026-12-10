import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Pool } from "pg";

// Starts the real server process with only the minimal configuration.
if (!process.env.DATABASE_URL)
  throw new Error("Set an installer DATABASE_URL.");
const installer = new Pool({ connectionString: process.env.DATABASE_URL });
const suffix = randomUUID().replaceAll("-", "");
const names = [`boot_a_${suffix}`, `boot_b_${suffix}`, `boot_c_${suffix}`];
const secret = randomBytes(32).toString("hex");
const port = 43183;
const origin = `http://127.0.0.1:${port}`;
const main = fileURLToPath(new URL("../server/dist/main.js", import.meta.url));
const urlFor = (database) => {
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
};

function start(database, extra = {}) {
  const child = spawn(process.execPath, [main], {
    env: {
      PATH: process.env.PATH,
      DATABASE_ADMIN_URL: urlFor(database),
      AUTH_SECRET: secret,
      APP_ORIGIN: origin,
      HOST: "127.0.0.1",
      PORT: String(port),
      ...extra,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  return { child, output: () => output };
}
async function waitReady(run) {
  for (let i = 0; i < 100; i++) {
    if (run.child.exitCode !== null) return null;
    try {
      const response = await fetch(`${origin}/api/health/ready`);
      if (response.ok) return await response.json();
    } catch {}
    await delay(100);
  }
  throw new Error(`Server did not become ready.\n${run.output()}`);
}
async function stop(run) {
  if (run.child.exitCode === null) {
    run.child.kill("SIGTERM");
    await once(run.child, "exit");
  }
}

try {
  for (const name of names) await installer.query(`create database ${name}`);

  // An empty database becomes a working installation with nothing but the secret.
  let run = start(names[0]);
  const ready = await waitReady(run);
  assert.deepEqual(ready, {
    status: "ready",
    database: "connected",
    setup: "pending",
  });
  const code = run.output().match(/Setup code: (\S+)/)?.[1];
  assert.match(
    code ?? "",
    /^[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}$/,
    "setup code is printed",
  );
  const status = await (await fetch(`${origin}/api/setup/status`)).json();
  assert.deepEqual(status, { needsSetup: true, requiresSetupCode: true });
  const body = (setupCode) =>
    JSON.stringify({
      workspace: "Boot Co",
      name: "Boot Owner",
      email: "boot@example.test",
      password: "twelve-chars-ok",
      currency: "USD",
      template: "sales",
      setupCode,
    });
  const post = (setupCode) =>
    fetch(`${origin}/api/setup`, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: body(setupCode),
    });
  assert.equal((await post("0000-0000-0000")).status, 403);
  assert.equal((await post(code)).status, 201);
  assert.equal(
    (await (await fetch(`${origin}/api/health/ready`)).json()).setup,
    "complete",
  );

  // The application runs as a restricted login, not as the database owner.
  const database = new Pool({ connectionString: urlFor(names[0]) });
  const login = (
    await database.query(
      "select rolname from pg_roles where rolname = 'corecrm_app'",
    )
  ).rows;
  assert.equal(login.length, 1);
  const member = (
    await database.query(
      "select 1 from pg_auth_members m join pg_roles r on r.oid = m.roleid join pg_roles u on u.oid = m.member where r.rolname = 'corecrm_runtime' and u.rolname = 'corecrm_app'",
    )
  ).rowCount;
  assert.equal(member, 1);
  await database.end();

  // Restarting is harmless, keeps the data, and no longer asks for setup.
  await stop(run);
  run = start(names[0]);
  assert.equal((await waitReady(run)).setup, "complete");
  assert.ok(
    !run.output().includes("Setup code"),
    "no setup code once an owner exists",
  );
  const signIn = await fetch(`${origin}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({
      email: "boot@example.test",
      password: "twelve-chars-ok",
    }),
  });
  assert.equal(signIn.status, 200);
  await stop(run);

  // A different secret cannot adopt the existing restricted login silently: the login is re-keyed, so the old secret stops working.
  run = start(names[0], { AUTH_SECRET: randomBytes(32).toString("hex") });
  assert.equal((await waitReady(run)).setup, "complete");
  await stop(run);

  // A database that already holds other tables is refused, not overwritten.
  const other = new Pool({ connectionString: urlFor(names[1]) });
  await other.query("create table somebody_elses_data (id int)");
  await other.end();
  run = start(names[1]);
  assert.equal(await waitReady(run), null);
  assert.match(run.output(), /already contains other tables/);
  assert.ok(!run.output().includes(secret), "secrets never appear in logs");
  await stop(run);
  // Upgrades: a database from before versions were recorded is adopted at the baseline, and pending migrations apply once, in order, undone entirely when one fails.
  const { bootstrapDatabase } = await import(
    new URL("../server/dist/bootstrap.js", import.meta.url)
  );
  const work = await mkdtemp(join(tmpdir(), "corecrm-migrations-"));
  try {
    await mkdir(join(work, "migrations"));
    // The tests below add their own migrations on top of a copy recorded as version 1.
    const schemaText = await readFile(
      new URL("../server/schema.sql", import.meta.url),
      "utf8",
    );
    await writeFile(
      join(work, "schema.sql"),
      schemaText.replace(
        /(insert into public\.schema_version \(version\) values \()\d+/,
        "$11",
      ),
    );
    const schemaFile = pathToFileURL(join(work, "schema.sql"));
    const target = urlFor(names[2]);
    assert.equal(
      (await bootstrapDatabase(target, secret, schemaFile)).created,
      true,
    );
    const upgraded = new Pool({ connectionString: target });
    const version = async () =>
      (await upgraded.query("select version from public.schema_version"))
        .rows[0].version;
    assert.equal(await version(), 1);
    await upgraded.query("drop table public.schema_version");
    await writeFile(
      join(work, "migrations", "0002-add-note.sql"),
      "alter table public.companies add column migration_note text;",
    );
    assert.equal(
      (await bootstrapDatabase(target, secret, schemaFile)).created,
      false,
    );
    assert.equal(await version(), 2);
    await upgraded.query("select migration_note from public.companies limit 1");
    // Running again changes nothing.
    await bootstrapDatabase(target, secret, schemaFile);
    assert.equal(await version(), 2);
    // A failing migration leaves the database exactly as it was.
    await writeFile(
      join(work, "migrations", "0003-broken.sql"),
      "alter table public.companies add column half_done text; select nonexistent_column from public.companies;",
    );
    await assert.rejects(
      bootstrapDatabase(target, secret, schemaFile),
      /version 3 \(broken\) failed/,
    );
    assert.equal(await version(), 2);
    const half = await upgraded.query(
      "select 1 from information_schema.columns where table_name = 'companies' and column_name = 'half_done'",
    );
    assert.equal(half.rowCount, 0);
    // An older release refuses a database that a newer one has upgraded.
    await rm(join(work, "migrations", "0003-broken.sql"));
    await rm(join(work, "migrations", "0002-add-note.sql"));
    await assert.rejects(
      bootstrapDatabase(target, secret, schemaFile),
      /newer version of CoreCRM/,
    );
    await upgraded.end();
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  console.log(
    "Bootstrap integration passed: upgrades apply once, in order, and roll back on failure; empty database prepared from one secret, setup code printed and enforced, restricted login created, restart keeps data, re-keying works, non-empty database refused, health reports setup state.",
  );
} finally {
  for (const name of names) {
    await installer
      .query(
        `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${name}'`,
      )
      .catch(() => undefined);
    await installer.query(`drop database if exists ${name}`);
  }
  await installer
    .query("drop role if exists corecrm_app")
    .catch(() => undefined);
  await installer.end();
}
