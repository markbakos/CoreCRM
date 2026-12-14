import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";
import { createJobWorker } from "../server/dist/jobs.js";
import { importRunHandler } from "../server/dist/import-runs.js";

// Large imports: uploaded in parts, worked through in the background, resumable and cancellable.
const fx = await startApiFixture("runs");
try {
  const { admin, runtime, W, ok, refused } = fx;
  const worker = createJobWorker({
    pool: runtime,
    handlers: { "import.run": importRunHandler(runtime) },
  });
  const row = (name, extra = {}) => ({
    name,
    domain: "",
    industry: "",
    notes: "",
    custom: {},
    ...extra,
  });
  const begin = (extra = {}) =>
    ok(
      "POST",
      "import-runs",
      { kind: "companies", duplicates: "skip", ...extra },
      "member",
      201,
    );
  const upload = (id, rows, who = "member") =>
    ok("POST", `import-runs/${id}/parts`, { rows }, who);
  const state = (id, who = "member") =>
    ok("GET", `import-runs/${id}`, undefined, who);
  const count = async () =>
    (
      await admin.query(
        "select count(*)::int as n from public.companies where workspace_id = $1",
        [W],
      )
    ).rows[0].n;
  const retryNow = () =>
    admin.query(
      "update public.jobs set run_at = statement_timestamp() where kind = 'import.run' and status = 'queued'",
    );

  // A big file: 25,000 rows in parts, with a few bad ones, processed with progress and a report.
  const big = await begin();
  const names = Array.from({ length: 25_000 }, (_, i) => `Company ${i}`);
  names[10] = "";
  names[20_000] = "Company 5"; // a repeat of an earlier row
  for (let i = 0; i < names.length; i += 2000)
    await upload(
      big.id,
      names.slice(i, i + 2000).map((n) => row(n)),
    );
  let progress = await state(big.id);
  assert.deepEqual(
    [
      progress.status,
      progress.partsTotal,
      progress.rowsTotal,
      progress.partsDone,
    ],
    ["uploading", 13, 25_000, 0],
  );
  assert.equal(await count(), 0, "nothing is imported before it starts");
  await ok("POST", `import-runs/${big.id}/start`, undefined, "member");
  await refused(
    "POST",
    `import-runs/${big.id}/start`,
    undefined,
    "member",
    409,
  );
  await refused(
    "POST",
    `import-runs/${big.id}/parts`,
    { rows: [row("late")] },
    "member",
    409,
  );
  await worker.tick();
  progress = await state(big.id);
  assert.equal(progress.status, "done");
  assert.deepEqual(
    [progress.rowsDone, progress.created, progress.invalid, progress.duplicate],
    [25_000, 24_998, 1, 1],
  );
  assert.equal(await count(), 24_998);
  assert.deepEqual(
    progress.problems.map((p) => [p.row, p.status]),
    [
      [11, "invalid"],
      [20_001, "duplicate"],
    ],
  );
  assert.equal(
    (await admin.query("select count(*)::int as n from public.import_parts"))
      .rows[0].n,
    0,
    "uploaded rows are dropped when done",
  );

  // Resuming: a failure partway does not redo finished parts or lose the rest.
  const resumable = await begin({ duplicates: "import" });
  for (let i = 0; i < 3; i++)
    await upload(resumable.id, [row(`Resume ${i}a`), row(`Resume ${i}b`)]);
  const lost = (
    await admin.query(
      "select first_row, rows from public.import_parts where run_id = $1 and seq = 1",
      [resumable.id],
    )
  ).rows[0];
  await admin.query(
    "delete from public.import_parts where run_id = $1 and seq = 1",
    [resumable.id],
  );
  const before = await count();
  await ok("POST", `import-runs/${resumable.id}/start`, undefined, "member");
  await worker.tick();
  progress = await state(resumable.id);
  assert.deepEqual(
    [progress.status, progress.partsDone, progress.created],
    ["running", 1, 2],
    "the first part is saved, the failure stops it",
  );
  assert.equal(await count(), before + 2);
  await admin.query(
    "insert into public.import_parts (run_id, seq, first_row, rows) values ($1, 1, $2, $3)",
    [resumable.id, lost.first_row, JSON.stringify(lost.rows)],
  );
  await retryNow();
  await worker.tick();
  progress = await state(resumable.id);
  assert.deepEqual(
    [progress.status, progress.partsDone, progress.created],
    ["done", 3, 6],
  );
  assert.equal(await count(), before + 6, "each part counted exactly once");

  // Cancelling keeps what was imported and drops the rest.
  const cancelled = await begin();
  for (let i = 0; i < 3; i++) await upload(cancelled.id, [row(`Cancel ${i}`)]);
  const done = await count();
  await admin.query(
    "delete from public.import_parts where run_id = $1 and seq = 1",
    [cancelled.id],
  );
  await ok("POST", `import-runs/${cancelled.id}/start`, undefined, "member");
  await worker.tick();
  assert.equal(await count(), done + 1);
  const stopped = await ok(
    "POST",
    `import-runs/${cancelled.id}/cancel`,
    undefined,
    "member",
  );
  assert.equal(stopped.status, "cancelled");
  await retryNow();
  await worker.tick();
  assert.equal(await count(), done + 1, "a cancelled import does nothing more");
  await refused(
    "POST",
    `import-runs/${cancelled.id}/cancel`,
    undefined,
    "member",
    409,
  );

  // Updates by key, like the normal import.
  const update = await begin({ mode: "update" });
  await upload(update.id, [
    row("Company 7", { industry: "Software" }),
    row("Not there at all"),
  ]);
  await ok("POST", `import-runs/${update.id}/start`, undefined, "member");
  await worker.tick();
  progress = await state(update.id);
  assert.deepEqual(
    [progress.updated, progress.missing, progress.created],
    [1, 1, 0],
  );
  assert.equal(
    (
      await admin.query(
        "select industry from public.companies where workspace_id = $1 and name = 'Company 7'",
        [W],
      )
    ).rows[0].industry,
    "Software",
  );

  // Contacts work the same way.
  const contacts = await ok(
    "POST",
    "import-runs",
    { kind: "contacts", duplicates: "skip" },
    "member",
    201,
  );
  await upload(contacts.id, [
    {
      name: "Ann Lee",
      email: "ann@x.test",
      phone: "",
      jobTitle: "",
      notes: "",
      companyName: "Acme Ltd",
      emails: [],
      phones: [],
      custom: {},
    },
  ]);
  await ok("POST", `import-runs/${contacts.id}/start`, undefined, "member");
  await worker.tick();
  progress = await state(contacts.id);
  assert.deepEqual(
    [progress.status, progress.created, progress.companiesCreated],
    ["done", 1, 1],
  );

  // Rules: people see their own runs (admins see all), no bad rows, no empty start, size and concurrency limits, no crossing workspaces.
  const mine = await begin();
  await refused("GET", `import-runs/${mine.id}`, undefined, "other", 404);
  await refused(
    "GET",
    `/api/workspaces/${fx.otherWorkspace}/import-runs/${mine.id}`,
    undefined,
    "other",
    404,
  );
  assert.equal(
    (await state(mine.id, "owner")).status,
    "uploading",
    "admins can see members' runs",
  );
  await refused(
    "POST",
    `import-runs/${mine.id}/start`,
    undefined,
    "member",
    400,
  );
  await refused(
    "POST",
    `import-runs/${mine.id}/parts`,
    { rows: [{ name: "x", surprise: 1 }] },
    "member",
  );
  await refused("POST", `import-runs/${mine.id}/parts`, { rows: [] }, "member");
  await refused(
    "POST",
    "import-runs",
    { kind: "deals", duplicates: "skip" },
    "member",
  );
  await admin.query(
    "update public.import_runs set rows_total = 99999 where id = $1",
    [mine.id],
  );
  await refused(
    "POST",
    `import-runs/${mine.id}/parts`,
    { rows: [row("a"), row("b")] },
    "member",
  );
  await begin();
  await begin();
  await refused(
    "POST",
    "import-runs",
    { kind: "companies", duplicates: "skip" },
    "member",
    409,
  );

  console.log(
    "Large imports passed: 25,000 rows uploaded in parts and imported in the background with progress and a row-numbered report, resumed after a failure without repeating finished parts, cancelled cleanly, update and contact modes, and ownership, size and concurrency limits.",
  );
} finally {
  await fx.close();
}
