import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";

// The admin health report.
const fx = await startApiFixture("health");
try {
  const { admin, runtime, W, ok, refused } = fx;
  await refused("GET", "health", undefined, "member", 403);
  await refused(
    "GET",
    `/api/workspaces/${fx.otherWorkspace}/health`,
    undefined,
    "owner",
    404,
  );

  let report = await ok("GET", "health", undefined, "owner");
  assert.equal(report.schemaVersion, 4);
  assert.deepEqual(report.jobs, {
    queued: 0,
    running: 0,
    failed: 0,
    overdueSeconds: null,
    recentFailures: [],
  });
  assert.deepEqual(report.mail, {
    configured: false,
    sentLast24h: 0,
    failedLast24h: 0,
    lastError: null,
  });
  assert.deepEqual(
    [report.push.devices, report.imports.active, report.dataCheck],
    [0, 0, null],
  );

  // Waiting, failed and overdue work shows up, only for this workspace.
  await admin.query(
    "insert into public.jobs (workspace_id, kind, run_at) values ($1, 'x', now() - interval '10 minutes'), ($1, 'y', now() + interval '1 hour')",
    [W],
  );
  await admin.query(
    "insert into public.jobs (workspace_id, kind, status, last_error, finished_at) values ($1, 'mail.send', 'failed', 'Connection refused', now())",
    [W],
  );
  await admin.query(
    "insert into public.jobs (workspace_id, kind) values ($1, 'elsewhere')",
    [fx.otherWorkspace],
  );
  report = await ok("GET", "health", undefined, "owner");
  assert.deepEqual([report.jobs.queued, report.jobs.failed], [2, 1]);
  assert.ok(
    report.jobs.overdueSeconds >= 590 && report.jobs.overdueSeconds < 700,
  );
  assert.deepEqual(
    report.jobs.recentFailures.map((f) => [f.kind, f.lastError]),
    [["mail.send", "Connection refused"]],
  );

  // Mail, devices, imports and the nightly check.
  await admin.query(
    "insert into public.mail_log (workspace_id, to_address, kind, subject, status, error) values ($1, 'a@b.test', 'k', 's', 'sent', null), ($1, 'a@b.test', 'k', 's', 'failed', 'Wrong password'), ($1, 'a@b.test', 'k', 'old', 'failed', 'ancient')",
    [W],
  );
  await admin.query(
    "update public.mail_log set created_at = now() - interval '3 days' where subject = 'old'",
  );
  await admin.query(
    "insert into public.import_runs (workspace_id, user_id, kind, options) select $1, user_id, 'companies', '{}' from public.workspace_members where workspace_id = $1 limit 1",
    [W],
  );
  await admin.query(
    'insert into public.health_reports (workspace_id, kind, result) values ($1, \'consistency\', \'{"scanned": 10, "problems": 2, "complete": true, "examples": []}\')',
    [W],
  );
  await admin.query(
    "insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) select user_id, 'https://push.example.com/a', 'pppppppppppp', 'aaaaaaaaaaaa' from public.workspace_members where workspace_id = $1 limit 1",
    [W],
  );
  await ok(
    "PUT",
    "mail",
    {
      host: "127.0.0.1",
      port: 2525,
      security: "none",
      username: "",
      password: "",
      fromName: "",
      fromAddress: "crm@acme.test",
    },
    "owner",
  );
  report = await ok("GET", "health", undefined, "owner");
  assert.deepEqual(report.mail, {
    configured: true,
    sentLast24h: 1,
    failedLast24h: 1,
    lastError: "Wrong password",
  });
  assert.deepEqual([report.push.devices, report.imports.active], [1, 1]);
  assert.deepEqual(
    [
      report.dataCheck.scanned,
      report.dataCheck.problems,
      report.dataCheck.complete,
    ],
    [10, 2, true],
  );
  assert.ok(report.dataCheck.ranAt);
  void runtime;

  console.log(
    "Health report passed: admin-only, this workspace only, with schema version, job counts and overdue age, recent failures, mail results, devices, active imports and the nightly data check.",
  );
} finally {
  await fx.close();
}
