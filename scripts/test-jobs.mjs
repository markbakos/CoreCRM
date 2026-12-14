import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";
import { createJobWorker, enqueueJob } from "../server/dist/jobs.js";

// The job queue: ordering, retries, crash recovery, no double runs, schedules and the admin routes.
const fx = await startApiFixture("jobs");
try {
  const { admin, runtime, W, ok, refused } = fx;
  const row = async (id) =>
    (await admin.query("select * from public.jobs where id = $1", [id]))
      .rows[0];
  const seen = [];
  let failUntil = 0;
  const handlers = {
    note: async (job) => {
      seen.push(job.payload.n);
    },
    flaky: async (job) => {
      if (job.attempt <= failUntil)
        throw new Error(`try ${job.attempt} failed`);
      seen.push(`flaky:${job.attempt}`);
    },
    sched: async () => {
      seen.push("sched");
    },
  };
  const worker = () => createJobWorker({ pool: runtime, handlers });

  // Due jobs run in order; future ones wait; a dedupe key is used once, even after the job is done.
  const first = await enqueueJob(runtime, {
    kind: "note",
    workspaceId: W,
    payload: { n: 1 },
    dedupeKey: "k1",
  });
  await enqueueJob(runtime, {
    kind: "note",
    workspaceId: W,
    payload: { n: 2 },
    runAt: new Date(Date.now() - 1000),
  });
  await enqueueJob(runtime, {
    kind: "note",
    workspaceId: W,
    payload: { n: 3 },
    runAt: new Date(Date.now() + 3_600_000),
  });
  assert.equal(
    await enqueueJob(runtime, {
      kind: "note",
      payload: { n: 9 },
      dedupeKey: "k1",
    }),
    null,
  );
  await worker().tick();
  assert.deepEqual(seen, [2, 1]);
  assert.equal((await row(first)).status, "done");
  assert.equal(
    await enqueueJob(runtime, {
      kind: "note",
      payload: { n: 9 },
      dedupeKey: "k1",
    }),
    null,
  );
  await worker().tick();
  assert.deepEqual(seen, [2, 1], "future job did not run");

  // A failing job is retried later with a reason, then succeeds.
  failUntil = 1;
  const flaky = await enqueueJob(runtime, { kind: "flaky", workspaceId: W });
  await worker().tick();
  let state = await row(flaky);
  assert.equal(state.status, "queued");
  assert.equal(state.attempts, 1);
  assert.equal(state.last_error, "try 1 failed");
  assert.ok(state.run_at > new Date(), "waits before the next try");
  await admin.query("update public.jobs set run_at = now() where id = $1", [
    flaky,
  ]);
  await worker().tick();
  state = await row(flaky);
  assert.equal(state.status, "done");
  assert.equal(state.last_error, null);

  // Out of attempts: failed for good, then an admin retries it.
  failUntil = 99;
  const doomed = await enqueueJob(runtime, {
    kind: "flaky",
    workspaceId: W,
    maxAttempts: 2,
  });
  await worker().tick();
  await admin.query("update public.jobs set run_at = now() where id = $1", [
    doomed,
  ]);
  await worker().tick();
  assert.equal((await row(doomed)).status, "failed");
  const listed = await ok("GET", "jobs?status=failed");
  assert.deepEqual(
    listed.items.map((j) => j.id),
    [doomed],
  );
  assert.equal(listed.items[0].payload, undefined, "payload is never returned");
  failUntil = 0;
  const retried = await ok("POST", `jobs/${doomed}/retry`);
  assert.equal(retried.status, "queued");
  assert.equal(retried.attempts, 0);
  await worker().tick();
  assert.equal((await row(doomed)).status, "done");
  await refused("POST", `jobs/${doomed}/retry`, undefined, "owner", 409);

  // A job left running by a stopped server is picked up again; one with no attempts left fails.
  const left = await enqueueJob(runtime, {
    kind: "note",
    workspaceId: W,
    payload: { n: "left" },
  });
  await admin.query(
    "update public.jobs set status = 'running', attempts = 1, locked_until = now() - interval '1 minute' where id = $1",
    [left],
  );
  const spent = await enqueueJob(runtime, {
    kind: "note",
    workspaceId: W,
    payload: { n: "spent" },
    maxAttempts: 1,
  });
  await admin.query(
    "update public.jobs set status = 'running', attempts = 1, locked_until = now() - interval '1 minute' where id = $1",
    [spent],
  );
  const live = await enqueueJob(runtime, {
    kind: "note",
    workspaceId: W,
    payload: { n: "live" },
  });
  await admin.query(
    "update public.jobs set status = 'running', attempts = 1, locked_until = now() + interval '1 hour' where id = $1",
    [live],
  );
  await worker().tick();
  assert.equal((await row(left)).status, "done");
  assert.equal((await row(left)).attempts, 2);
  assert.equal((await row(spent)).status, "failed");
  assert.equal(
    (await row(live)).status,
    "running",
    "a job inside its lease is left alone",
  );
  assert.ok(!seen.includes("spent") && !seen.includes("live"));

  // Several workers at once never run one job twice.
  seen.length = 0;
  for (let n = 0; n < 30; n++)
    await enqueueJob(runtime, { kind: "note", payload: { n } });
  await Promise.all([worker().tick(), worker().tick(), worker().tick()]);
  assert.equal(seen.length, 30);
  assert.equal(new Set(seen).size, 30);

  // A schedule queues one job per slot, however many workers or ticks there are.
  seen.length = 0;
  const scheduled = () =>
    createJobWorker({
      pool: runtime,
      handlers,
      schedules: [{ kind: "sched", everyMs: 3_600_000 }],
    });
  const [a, b] = [scheduled(), scheduled()];
  await Promise.all([a.tick(), b.tick()]);
  await a.tick();
  assert.deepEqual(seen, ["sched"]);

  // A kind nobody handles fails with a clear reason instead of looping.
  const stray = await enqueueJob(runtime, {
    kind: "nobody",
    workspaceId: W,
    maxAttempts: 1,
  });
  await worker().tick();
  assert.equal((await row(stray)).status, "failed");
  assert.match((await row(stray)).last_error, /No handler for nobody/);

  // Cancel: only queued work; running work is refused.
  const later = await enqueueJob(runtime, {
    kind: "note",
    workspaceId: W,
    runAt: new Date(Date.now() + 3_600_000),
  });
  assert.equal((await ok("POST", `jobs/${later}/cancel`)).status, "cancelled");
  await refused("POST", `jobs/${later}/cancel`, undefined, "owner", 409);
  await refused("POST", `jobs/${live}/cancel`, undefined, "owner", 409);
  await refused(
    "POST",
    `jobs/${crypto.randomUUID()}/cancel`,
    undefined,
    "owner",
    404,
  );
  assert.equal((await ok("POST", `jobs/${later}/retry`)).status, "queued");

  // Members cannot see jobs; another workspace's admin cannot reach this one's.
  await refused("GET", "jobs", undefined, "member", 403);
  await refused("POST", `jobs/${later}/retry`, undefined, "member", 403);
  await refused("GET", `/api/workspaces/${W}/jobs`, undefined, "other", 404);
  const otherJob = await enqueueJob(runtime, {
    kind: "note",
    workspaceId: fx.otherWorkspace,
    runAt: new Date(Date.now() + 3_600_000),
  });
  await refused("POST", `jobs/${otherJob}/cancel`, undefined, "owner", 404);
  await refused("GET", "jobs?status=bogus", undefined, "owner", 400);

  // Finished jobs are removed after two weeks.
  const old = await enqueueJob(runtime, { kind: "note", workspaceId: W });
  await admin.query(
    "update public.jobs set status = 'done', finished_at = now() - interval '20 days' where id = $1",
    [old],
  );
  await worker().tick();
  assert.equal(await row(old), undefined);

  console.log(
    "Jobs integration passed: ordering, delayed jobs, one use of a dedupe key, retries with backoff, failure for good and admin retry, recovery after a stopped server, no double runs across workers, schedules, cancel, admin-only routes and clean-up.",
  );
} finally {
  await fx.close();
}
