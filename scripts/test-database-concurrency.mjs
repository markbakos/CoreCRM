import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { Pool } from "pg";

const workspace = randomUUID();
const companyA = randomUUID();
const companyB = randomUUID();
const contact = randomUUID();
const repeatableReadDeal = randomUUID();
const readCommittedDeal = randomUUID();
const pipeline = randomUUID();
const stage = randomUUID();

function insertDeal(client, id, company) {
  return client.query(
    `insert into public.deals (id, workspace_id, pipeline_id, stage_id, company_id, contact_id, title)
     values ($1, $2, $5, $6, $3, $4, 'Concurrency test deal')`,
    [id, workspace, company, contact, pipeline, stage],
  );
}

async function contactCompany(client) {
  const { rows } = await client.query(
    "select company_id from public.contacts where workspace_id = $1 and id = $2",
    [workspace, contact],
  );
  assert.equal(rows.length, 1);
  return rows[0].company_id;
}

async function assignContactCompany(client, company) {
  const { rowCount } = await client.query(
    "update public.contacts set company_id = $3 where workspace_id = $1 and id = $2",
    [workspace, contact, company],
  );
  assert.equal(rowCount, 1);
}

async function waitForBlocker(blocker, waitingPid) {
  const deadline = performance.now() + 2_500;
  while (performance.now() < deadline) {
    const { rows } = await blocker.query(
      "select pg_backend_pid() = any(pg_blocking_pids($1)) as blocked",
      [waitingPid],
    );
    if (rows[0].blocked) return;
    await delay(25);
  }
  assert.fail("The deal insert never waited on the contact writer.");
}

async function rollbackAndRelease(client) {
  try {
    await client.query("rollback");
  } finally {
    client.release(true);
  }
}

async function deleteFixtures(pool) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(
      "delete from public.deals where workspace_id = $1 and id in ($2, $3)",
      [workspace, repeatableReadDeal, readCommittedDeal],
    );
    await client.query(
      "delete from public.contacts where workspace_id = $1 and id = $2",
      [workspace, contact],
    );
    await client.query(
      "delete from public.companies where workspace_id = $1 and id in ($2, $3)",
      [workspace, companyA, companyB],
    );
    await client.query(
      "delete from public.pipeline_stages where workspace_id = $1 and id = $2",
      [workspace, stage],
    );
    await client.query(
      "delete from public.pipelines where workspace_id = $1 and id = $2",
      [workspace, pipeline],
    );
    await client.query("delete from public.workspaces where id = $1", [
      workspace,
    ]);
    await client.query("commit");
  } finally {
    await rollbackAndRelease(client);
  }
}

let step = "configure DATABASE_URL";
try {
  const connectionString = process.env.DATABASE_URL;
  assert.ok(connectionString);
  assert.ok(
    ["postgres:", "postgresql:"].includes(new URL(connectionString).protocol),
  );
  const pool = new Pool({
    connectionString,
    max: 2,
    connectionTimeoutMillis: 3_000,
    statement_timeout: 5_000,
    query_timeout: 6_000,
    idle_in_transaction_session_timeout: 10_000,
  });
  const clients = [];
  let fixturesMayExist = false;
  try {
    step = "create fixtures";
    const contactWriter = await pool.connect();
    clients.push(contactWriter);
    const dealWriter = await pool.connect();
    clients.push(dealWriter);

    await contactWriter.query("begin");
    await contactWriter.query(
      "insert into public.workspaces (id, name) values ($1, 'Concurrency test')",
      [workspace],
    );
    await contactWriter.query(
      "insert into public.pipelines (id, workspace_id, name, position) values ($2, $1, 'Sales', 0)",
      [workspace, pipeline],
    );
    await contactWriter.query(
      "insert into public.pipeline_stages (id, workspace_id, pipeline_id, name, kind, position) values ($3, $1, $2, 'New', 'open', 0)",
      [workspace, pipeline, stage],
    );
    await contactWriter.query(
      `insert into public.companies (id, workspace_id, name)
       values ($2, $1, 'Company A'), ($3, $1, 'Company B')`,
      [workspace, companyA, companyB],
    );
    await contactWriter.query(
      "insert into public.contacts (id, workspace_id, name) values ($2, $1, 'Test contact')",
      [workspace, contact],
    );
    fixturesMayExist = true;
    await contactWriter.query("commit");

    step = "Repeatable Read stale contact snapshot";
    await contactWriter.query("begin isolation level repeatable read");
    assert.equal(await contactCompany(contactWriter), null);
    await insertDeal(dealWriter, repeatableReadDeal, companyA);
    await assert.rejects(assignContactCompany(contactWriter, companyB), {
      code: "40001",
    });
    await contactWriter.query("rollback");
    assert.equal(await contactCompany(contactWriter), null);
    step = "Read Committed contact lock overlap";
    const { rows } = await dealWriter.query("select pg_backend_pid() as pid");
    await contactWriter.query("begin isolation level read committed");
    await assignContactCompany(contactWriter, companyA);
    await dealWriter.query("begin isolation level read committed");
    const pendingDeal = insertDeal(dealWriter, readCommittedDeal, companyB);
    // Handle an early rejection while observing the lock, then assert it below.
    void pendingDeal.catch(() => undefined);
    await waitForBlocker(contactWriter, rows[0].pid);
    await contactWriter.query("commit");

    step = "Read Committed mismatch rejection";
    await assert.rejects(pendingDeal, {
      code: "23514",
      constraint: "deals_contact_company_match",
    });
    await dealWriter.query("rollback");
    assert.equal(await contactCompany(contactWriter), companyA);
    const persistedDeals = await contactWriter.query(
      "select id from public.deals where workspace_id = $1 and id in ($2, $3)",
      [workspace, repeatableReadDeal, readCommittedDeal],
    );
    assert.deepEqual(persistedDeals.rows, [{ id: repeatableReadDeal }]);
  } finally {
    try {
      const rollbacks = await Promise.allSettled(
        clients.map(rollbackAndRelease),
      );
      try {
        if (fixturesMayExist) await deleteFixtures(pool);
        assert.ok(rollbacks.every(({ status }) => status === "fulfilled"));
      } catch (error) {
        step = "clean up fixtures and transactions";
        throw error;
      }
    } finally {
      await pool.end();
    }
  }
  console.log("PASS Repeatable Read rejects a stale contact update (40001).");
  console.log("PASS Read Committed blocks and rejects a conflicting deal.");
} catch {
  console.error(`FAIL ${step}.`);
  process.exitCode = 1;
}
