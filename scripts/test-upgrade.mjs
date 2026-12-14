import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";

// Starts the real server on a database created by the previous release and checks that the
// upgrade keeps the data and ends in exactly the schema a new install gets.
if (!process.env.DATABASE_URL)
  throw new Error("Set an installer DATABASE_URL.");
const previous = process.env.PREVIOUS_RELEASE ?? "v1.0.0";
const installer = new Pool({ connectionString: process.env.DATABASE_URL });
const suffix = randomUUID().replaceAll("-", "");
const names = { old: `upgrade_old_${suffix}`, fresh: `upgrade_new_${suffix}` };
const secret = randomBytes(32).toString("hex");
const port = 43184;
const origin = `http://127.0.0.1:${port}`;
const main = fileURLToPath(new URL("../server/dist/main.js", import.meta.url));
const urlFor = (database) => {
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
};

async function shape(pool) {
  const queries = {
    columns: `select table_name, column_name, data_type, is_nullable, column_default
      from information_schema.columns where table_schema = 'public'
      order by table_name, column_name`,
    indexes: `select tablename, indexdef from pg_indexes where schemaname = 'public' order by indexname`,
    constraints: `select conrelid::regclass::text as t, conname, pg_get_constraintdef(oid) as def
      from pg_constraint where connamespace = 'public'::regnamespace order by conname`,
    functions: `select proname, md5(prosrc) as body from pg_proc
      where pronamespace = 'public'::regnamespace order by proname`,
    grants: `select table_name, grantee, privilege_type from information_schema.role_table_grants
      where table_schema = 'public' and grantee = 'corecrm_runtime' order by 1, 3`,
  };
  const result = {};
  for (const [name, sql] of Object.entries(queries))
    result[name] = (await pool.query(sql)).rows;
  return result;
}

let child,
  output = "";
try {
  const oldSchema = execFileSync(
    "git",
    ["show", `${previous}:server/schema.sql`],
    {
      encoding: "utf8",
    },
  );
  const currentSchema = await readFile(
    new URL("../server/schema.sql", import.meta.url),
    "utf8",
  );
  for (const name of Object.values(names))
    await installer.query(`create database ${name}`);
  const old = new Pool({ connectionString: urlFor(names.old) });
  old.on("error", () => {});
  const fresh = new Pool({ connectionString: urlFor(names.fresh) });
  await fresh.query(currentSchema);
  await fresh.end();

  await old.query(oldSchema);
  const owner = randomUUID();
  const member = randomUUID();
  const workspace = randomUUID();
  for (const [id, email] of [
    [owner, "owner@example.test"],
    [member, "member@example.test"],
  ])
    await old.query(
      `insert into public.auth_users (id,name,email,"emailVerified","createdAt","updatedAt") values($1,'User',$2,false,now(),now())`,
      [id, email],
    );
  await old.query("insert into public.workspaces(id,name) values($1,'Acme')", [
    workspace,
  ]);
  await old.query(
    "insert into public.workspace_members values ($1,$2,'owner'),($1,$3,'member')",
    [workspace, owner, member],
  );
  const pipeline = randomUUID();
  const [open, won] = [randomUUID(), randomUUID()];
  await old.query(
    "insert into public.pipelines(id,workspace_id,name,position) values($1,$2,'Sales',0)",
    [pipeline, workspace],
  );
  await old.query(
    `insert into public.pipeline_stages(id,workspace_id,pipeline_id,name,kind,position)
     values ($1,$3,$4,'Lead','open',0),($2,$3,$4,'Won','won',1)`,
    [open, won, workspace, pipeline],
  );
  const addDeal = (title, stage, ownerId, nextAction) =>
    old.query(
      `insert into public.deals(workspace_id,pipeline_id,stage_id,title,owner_id,next_action)
       values ($1,$2,$3,$4,$5,$6)`,
      [workspace, pipeline, stage, title, ownerId, nextAction],
    );
  await addDeal("Owned", open, member, "Send quote");
  await addDeal("Unowned", open, null, "Call back");
  await addDeal("Blank", open, member, "   ");
  await addDeal("Closed", won, member, "Old note");
  await old.end();

  child = spawn(process.execPath, [main], {
    env: {
      PATH: process.env.PATH,
      DATABASE_ADMIN_URL: urlFor(names.old),
      AUTH_SECRET: secret,
      APP_ORIGIN: origin,
      HOST: "127.0.0.1",
      PORT: String(port),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  let ready = false;
  for (let i = 0; i < 150 && !ready; i++) {
    if (child.exitCode !== null) break;
    try {
      ready = (await fetch(`${origin}/api/health/ready`)).ok;
    } catch {}
    if (!ready) await delay(100);
  }
  assert.ok(ready, `Server did not start after the upgrade.\n${output}`);
  assert.match(output, /Upgraded the database to version 5/);

  const upgraded = new Pool({ connectionString: urlFor(names.old) });
  upgraded.on("error", () => {}); // the databases are dropped while idle connections remain
  const fresh2 = new Pool({ connectionString: urlFor(names.fresh) });
  fresh2.on("error", () => {});
  const [a, b] = [await shape(upgraded), await shape(fresh2)];
  for (const key of Object.keys(a))
    assert.deepEqual(
      a[key],
      b[key],
      `${key} differ between upgrade and new install`,
    );

  const tasks = (
    await upgraded.query(
      "select title, assignee_id, created_by, due_on from public.tasks order by title",
    )
  ).rows;
  assert.deepEqual(
    tasks.map((task) => task.title),
    ["Call back", "Send quote"],
    "only open deals' non-blank next actions become tasks",
  );
  assert.equal(tasks[0].assignee_id, null);
  assert.equal(
    tasks[0].created_by,
    owner,
    "unowned deal falls back to the workspace owner",
  );
  assert.equal(tasks[1].assignee_id, member);
  assert.equal(
    (await upgraded.query("select count(*)::int as n from public.deals"))
      .rows[0].n,
    4,
  );
  assert.equal(
    (await upgraded.query("select version from public.schema_version")).rows[0]
      .version,
    5,
  );
  await upgraded.end();
  await fresh2.end();
  console.log("Upgrade from", previous, "passed.");
} finally {
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    await delay(300);
  }
  for (const name of Object.values(names))
    await installer.query(`drop database if exists ${name} with (force)`);
  await installer.end();
}
