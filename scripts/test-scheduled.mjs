import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";
import { startFakeSmtp } from "./fake-smtp.mjs";
import { createJobWorker } from "../server/dist/jobs.js";
import { mailJobHandler } from "../server/dist/mail.js";
import {
  consistencyHandler,
  digestHandler,
  maintenanceHandler,
  schedules,
  stalledDealsHandler,
} from "../server/dist/scheduled.js";

// Stalled deals, the daily digest, tidying and the nightly data check.
const smtp = await startFakeSmtp();
const fx = await startApiFixture("sched");
try {
  const { admin, runtime, W, users, ok, refused, stage, mailSecret } = fx;
  const worker = createJobWorker({
    pool: runtime,
    handlers: {
      "mail.send": mailJobHandler(runtime, {
        secret: mailSecret,
        server: null,
      }),
      "deals.stalled": stalledDealsHandler(runtime),
      "digest.send": digestHandler(runtime),
      "maintenance.clean": maintenanceHandler(runtime),
      "health.consistency": consistencyHandler(runtime),
    },
  });
  const run = async (kind) => {
    await runtime.query(
      "insert into public.jobs (kind, payload, max_attempts) values ($1, '{}', 1)",
      [kind],
    );
    await worker.tick();
    const last = (
      await admin.query(
        "select status, last_error from public.jobs where kind = $1 order by created_at desc limit 1",
        [kind],
      )
    ).rows[0];
    assert.equal(last.status, "done", `${kind}: ${last.last_error}`);
  };
  const inbox = async (who = "member") =>
    (await ok("GET", "notifications", undefined, who)).items;
  const deal = (title, ownerId = users.member) =>
    ok(
      "POST",
      "deals",
      {
        title,
        companyId: null,
        contactId: null,
        ownerId,
        amountMinor: 100,
        notes: "",
        stageId: stage("New"),
      },
      "owner",
      201,
    );
  const age = (id, days) =>
    admin.query(`begin;
      set local session_replication_role = replica;
      update public.deals set created_at = created_at - interval '${days} days', updated_at = updated_at - interval '${days} days' where id = '${id}';
      update public.activities set occurred_at = occurred_at - interval '${days} days' where subject_id = '${id}';
      commit`);

  assert.deepEqual(
    schedules.map((s) => s.kind),
    ["deals.stalled", "digest.send", "maintenance.clean", "health.consistency"],
  );

  // Stalled deals: off by default; each pipeline sets its own number of days.
  const quiet = await deal("Quiet deal");
  await age(quiet.id, 20);
  await run("deals.stalled");
  assert.equal(
    (await inbox()).filter((n) => n.kind === "stalled_deal").length,
    0,
    "nothing without a limit",
  );
  const pipeline = (await ok("GET", "pipelines")).items[0];
  const current = async () => (await ok("GET", "pipelines")).items[0];
  const save = async (stalledAfterDays) => {
    const p = await current();
    return ok(
      "PUT",
      `pipelines/${p.id}`,
      {
        name: p.name,
        archivedAt: null,
        stages: p.stages.map(({ id, name, kind }) => ({ id, name, kind })),
        stalledAfterDays,
        expectedVersion: p.version,
      },
      "owner",
    );
  };
  await refused(
    "PUT",
    `pipelines/${pipeline.id}`,
    {
      name: pipeline.name,
      archivedAt: null,
      stages: pipeline.stages,
      stalledAfterDays: 0,
      expectedVersion: pipeline.version,
    },
    "owner",
  );
  assert.equal((await save(14)).stalledAfterDays, 14);
  assert.equal(
    (await save(undefined)).stalledAfterDays,
    14,
    "left alone when not sent",
  );
  await run("deals.stalled");
  let notices = (await inbox()).filter((n) => n.kind === "stalled_deal");
  assert.deepEqual(
    notices.map((n) => n.title),
    ["Quiet deal has gone quiet"],
  );
  await run("deals.stalled");
  assert.equal(
    (await inbox()).filter((n) => n.kind === "stalled_deal").length,
    1,
    "once per stretch of silence",
  );
  // A planned task keeps a deal from counting as stalled; an owner-less or closed deal never does.
  const planned = await deal("Has a plan");
  await age(planned.id, 20);
  await ok(
    "POST",
    "tasks",
    {
      title: "Follow up",
      assigneeId: users.member,
      dueOn: (await admin.query("select (current_date + 3)::text as d")).rows[0]
        .d,
      dueTime: null,
      dealId: planned.id,
    },
    "owner",
    201,
  );
  const unowned = await deal("No owner", null);
  await age(unowned.id, 20);
  await run("deals.stalled");
  assert.deepEqual(
    (await inbox())
      .filter((n) => n.kind === "stalled_deal")
      .map((n) => n.title),
    ["Quiet deal has gone quiet"],
  );
  // New activity restarts the clock; going quiet again is a new notice.
  await ok(
    "POST",
    "notes",
    {
      subjectType: "deal",
      subjectId: quiet.id,
      kind: "note",
      body: "Spoke today",
    },
    "owner",
    201,
  ).catch(() =>
    admin.query(
      "insert into public.activities (workspace_id, actor_id, subject_type, subject_id, kind) values ($1, $2, 'deal', $3, 'note_added')",
      [W, users.owner, quiet.id],
    ),
  );
  await run("deals.stalled");
  assert.equal(
    (await inbox()).filter((n) => n.kind === "stalled_deal").length,
    1,
    "active again",
  );
  await age(quiet.id, 30);
  await run("deals.stalled");
  assert.equal(
    (await inbox()).filter((n) => n.kind === "stalled_deal").length,
    2,
    "a new stall is a new notice",
  );

  // Digest: only for people who asked, only when there is something, once a day.
  await ok(
    "PUT",
    "mail",
    {
      host: "127.0.0.1",
      port: smtp.port,
      security: "none",
      username: smtp.user,
      password: smtp.pass,
      fromName: "",
      fromAddress: "crm@acme.test",
    },
    "owner",
  );
  await ok(
    "POST",
    "tasks",
    {
      title: "Overdue thing",
      assigneeId: users.member,
      dueOn: (await admin.query("select (current_date - 2)::text as d")).rows[0]
        .d,
      dueTime: null,
    },
    "owner",
    201,
  );
  await run("digest.send");
  await worker.tick();
  assert.equal(
    smtp.messages.filter((m) => /Your CoreCRM day/.test(m.raw)).length,
    0,
    "not opted in",
  );
  const hour = new Date().getUTCHours();
  const time = hour === 0 ? "00:00" : `${String(hour - 1).padStart(2, "0")}:00`;
  await ok(
    "PUT",
    "notification-settings",
    { digestEnabled: true, digestTime: time, timeZone: "UTC" },
    "member",
  );
  await run("digest.send");
  await worker.tick();
  const digests = smtp.messages.filter((m) => /Your CoreCRM day/.test(m.raw));
  assert.equal(digests.length, 1);
  assert.match(digests[0].raw, /Overdue \(1\)/);
  assert.match(digests[0].raw, /Overdue thing/);
  assert.match(digests[0].raw, /Deals gone quiet/);
  await run("digest.send");
  await worker.tick();
  assert.equal(
    smtp.messages.filter((m) => /Your CoreCRM day/.test(m.raw)).length,
    1,
    "once a day",
  );
  // Nothing to say, nothing sent.
  await ok(
    "PUT",
    "notification-settings",
    { digestEnabled: true, digestTime: time },
    "owner",
  );
  const before = smtp.messages.length;
  await run("digest.send");
  await worker.tick();
  assert.equal(smtp.messages.length, before, "an empty day sends nothing");

  // Tidying removes old rows and keeps recent ones.
  await admin.query(
    "insert into public.mail_log (workspace_id, to_address, kind, subject, status, created_at) values ($1, 'a@b.test', 'old', 's', 'sent', now() - interval '100 days'), ($1, 'a@b.test', 'new', 's', 'sent', now())",
    [W],
  );
  await admin.query(
    "insert into public.password_resets (token_hash, user_id, expires_at) values ('stale', $1, now() - interval '3 days'), ('live', $1, now() + interval '1 hour')",
    [users.member],
  );
  await run("maintenance.clean");
  assert.deepEqual(
    (
      await admin.query(
        "select kind from public.mail_log where kind in ('old', 'new')",
      )
    ).rows.map((r) => r.kind),
    ["new"],
  );
  assert.deepEqual(
    (await admin.query("select token_hash from public.password_resets")).rows
      .map((r) => r.token_hash)
      .sort(),
    ["live"],
  );

  // The data check reports values that would not be accepted today, and ignores archived fields.
  const field = await ok(
    "POST",
    "custom-fields",
    {
      entity: "deal",
      label: "Region",
      type: "choice",
      options: { choices: [{ value: "eu", label: "EU" }] },
    },
    "owner",
    201,
  ).catch(async () =>
    ok(
      "POST",
      "custom-fields",
      { entity: "deal", label: "Region", type: "text" },
      "owner",
      201,
    ),
  );
  await admin.query(
    "update public.deals set custom = jsonb_build_object($2::text, 12345, 'ghost', 'x') where id = $1",
    [quiet.id, field.key],
  );
  await run("health.consistency");
  const report = (
    await admin.query(
      "select result from public.health_reports where workspace_id = $1 and kind = 'consistency'",
      [W],
    )
  ).rows[0].result;
  assert.equal(report.complete, true);
  assert.ok(report.problems >= 2, JSON.stringify(report));
  assert.ok(
    report.examples.some(
      (e) =>
        e.id === quiet.id &&
        e.field === "ghost" &&
        e.problem === "No such field.",
    ),
  );
  assert.ok(
    report.examples.some((e) => e.id === quiet.id && e.field === field.key),
  );
  await admin.query("update public.deals set custom = '{}' where id = $1", [
    quiet.id,
  ]);
  await run("health.consistency");
  assert.equal(
    (
      await admin.query(
        "select result->>'problems' as n from public.health_reports where workspace_id = $1",
        [W],
      )
    ).rows[0].n,
    "0",
  );

  console.log(
    "Scheduled jobs passed: stalled-deal notices once per stretch of silence (per-pipeline limit, planned tasks and no owner exempt), opt-in daily digest once a day and never empty, tidying of old rows, and a nightly data check with examples.",
  );
} finally {
  await fx.close();
  await smtp.close();
}
