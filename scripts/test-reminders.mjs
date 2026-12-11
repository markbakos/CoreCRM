import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";
import { createJobWorker } from "../server/dist/jobs.js";
import { taskReminderHandler } from "../server/dist/reminders.js";

// Reminders, snoozing and repeating tasks, end to end through the job worker.
const fx = await startApiFixture("remind");
try {
  const { admin, runtime, W, users, ok, refused } = fx;
  const worker = createJobWorker({
    pool: runtime,
    handlers: { "task.remind": taskReminderHandler(runtime) },
  });
  const today = (
    await admin.query(
      "select (statement_timestamp() at time zone w.time_zone)::date::text as d from public.workspaces w where id = $1",
      [W],
    )
  ).rows[0].d;
  const day = (offset) =>
    admin.query("select ($1::date + $2::int)::text as d", [today, offset]);
  const date = async (offset) => (await day(offset)).rows[0].d;
  const base = {
    assigneeId: users.member,
    dueTime: null,
    companyId: null,
    contactId: null,
    dealId: null,
  };
  const make = (extra) =>
    ok("POST", "tasks", { ...base, ...extra }, "owner", 201);
  const reminders = () =>
    admin.query(
      "select id, run_at, status, payload from public.jobs where kind = 'task.remind' order by created_at",
    );
  const inbox = async () =>
    (await ok("GET", "notifications", undefined, "member")).items;
  const fire = async () => {
    await admin.query(
      "update public.jobs set run_at = statement_timestamp() - interval '1 second' where kind = 'task.remind' and status = 'queued'",
    );
    await worker.tick();
  };

  // A task with a reminder queues one job; without one, none.
  await make({ title: "No reminder", dueOn: await date(3) });
  assert.equal((await reminders()).rowCount, 0);
  const task = await make({
    title: "Call Ann",
    dueOn: await date(3),
    dueTime: "10:00",
    remindBeforeMinutes: 60,
  });
  assert.equal(task.remindBeforeMinutes, 60);
  let jobs = await reminders();
  assert.equal(jobs.rowCount, 1);
  const expected = (
    await admin.query(
      "select ($1::date + time '09:00') at time zone w.time_zone as at from public.workspaces w where id = $2",
      [await date(3), W],
    )
  ).rows[0].at;
  assert.equal(
    new Date(jobs.rows[0].run_at).getTime(),
    new Date(expected).getTime(),
    "an hour before 10:00 in the workspace's time zone",
  );

  // It fires once, to the assignee.
  await fire();
  const got = (await inbox()).filter((n) => n.kind === "task_due");
  assert.equal(got.length, 1);
  assert.equal(got[0].title, "Task due: Call Ann");
  await fire();
  assert.equal(
    (await inbox()).filter((n) => n.kind === "task_due").length,
    1,
    "never twice",
  );

  // Moving, completing or archiving a task makes its old reminder do nothing.
  const moved = await make({
    title: "Moved",
    dueOn: await date(2),
    remindBeforeMinutes: 0,
  });
  await ok(
    "PATCH",
    `tasks/${moved.id}`,
    {
      title: "Moved",
      assigneeId: users.member,
      dueOn: await date(9),
      dueTime: null,
      remindBeforeMinutes: 0,
      recurrence: null,
      expectedVersion: moved.version,
    },
    "owner",
  );
  const finished = await make({
    title: "Finished",
    dueOn: await date(2),
    remindBeforeMinutes: 0,
  });
  await ok("POST", `tasks/${finished.id}/complete`, undefined, "owner");
  const gone = await make({
    title: "Gone",
    dueOn: await date(2),
    remindBeforeMinutes: 0,
  });
  await ok("DELETE", `tasks/${gone.id}`, undefined, "owner", 204);
  await admin.query(
    "update public.jobs set run_at = statement_timestamp() - interval '1 second' where kind = 'task.remind' and status = 'queued'",
  );
  await worker.tick();
  const titles = (await inbox()).map((n) => n.title);
  assert.ok(
    !titles.includes("Task due: Finished") &&
      !titles.includes("Task due: Gone"),
  );
  assert.equal(
    titles.filter((t) => t === "Task due: Moved").length,
    1,
    "only the new date's reminder is live",
  );
  const movedRows = await admin.query(
    "select count(*)::int as n from public.notifications where title = 'Task due: Moved'",
  );
  assert.equal(movedRows.rows[0].n, 1);

  // Snoozing sets a new time and replaces the reminder.
  const snoozable = await make({
    title: "Snooze me",
    dueOn: await date(1),
    remindBeforeMinutes: 15,
  });
  const until = new Date(Date.now() + 3 * 3_600_000).toISOString();
  const snoozed = await ok(
    "POST",
    `tasks/${snoozable.id}/snooze`,
    { until },
    "owner",
  );
  assert.equal(new Date(snoozed.snoozedUntil).toISOString(), until);
  const live = await admin.query(
    "select run_at from public.jobs where kind = 'task.remind' and status = 'queued' and payload->>'taskId' = $1 order by run_at",
    [snoozable.id],
  );
  assert.ok(
    live.rows.some(
      (r) =>
        Math.abs(new Date(r.run_at).getTime() - new Date(until).getTime()) <
        1000,
    ),
  );
  await refused(
    "POST",
    `tasks/${snoozable.id}/snooze`,
    { until: new Date(Date.now() - 1000).toISOString() },
    "owner",
  );
  await refused(
    "POST",
    `tasks/${snoozable.id}/snooze`,
    { until: new Date(Date.now() + 400 * 86_400_000).toISOString() },
    "owner",
  );
  await refused(
    "POST",
    `tasks/${snoozable.id}/snooze`,
    { until: "tomorrow" },
    "owner",
  );
  await fire();
  assert.equal(
    (await inbox()).filter((n) => n.title === "Task due: Snooze me").length,
    1,
    "the snooze fires, the old time does not",
  );
  // Saving the task again clears the snooze.
  const cleared = await ok(
    "PATCH",
    `tasks/${snoozable.id}`,
    {
      title: "Snooze me",
      assigneeId: users.member,
      dueOn: await date(1),
      dueTime: null,
      remindBeforeMinutes: 15,
      recurrence: null,
      expectedVersion: snoozed.version,
    },
    "owner",
  );
  assert.equal(cleared.snoozedUntil, null);

  // Validation.
  await refused(
    "POST",
    "tasks",
    { ...base, title: "x", dueOn: null, remindBeforeMinutes: 15 },
    "owner",
  );
  await refused(
    "POST",
    "tasks",
    {
      ...base,
      title: "x",
      dueOn: null,
      recurrence: { unit: "day", every: 1, ends: { type: "never" } },
    },
    "owner",
  );
  await refused(
    "POST",
    "tasks",
    { ...base, title: "x", dueOn: await date(1), remindBeforeMinutes: 7 },
    "owner",
  );
  await refused(
    "POST",
    "tasks",
    {
      ...base,
      title: "x",
      dueOn: await date(1),
      recurrence: { unit: "year", every: 1, ends: { type: "never" } },
    },
    "owner",
  );

  // Repeating: completing creates the next, keeping everything else, and ends as asked.
  const weekly = {
    unit: "week",
    every: 1,
    weekdays: [],
    ends: { type: "count", count: 2 },
  };
  const first = await make({
    title: "Weekly report",
    dueOn: await date(1),
    dueTime: "09:30",
    remindBeforeMinutes: 15,
    recurrence: weekly,
  });
  await ok("POST", `tasks/${first.id}/complete`, undefined, "owner");
  let open = (
    await ok("GET", "tasks?status=open", undefined, "owner")
  ).items.filter((t) => t.title === "Weekly report");
  assert.equal(open.length, 1);
  assert.equal(open[0].dueOn, await date(8));
  assert.deepEqual(
    [open[0].dueTime, open[0].remindBeforeMinutes, open[0].assigneeId],
    ["09:30", 15, users.member],
  );
  assert.deepEqual(open[0].recurrence, weekly);
  await ok("POST", `tasks/${open[0].id}/complete`, undefined, "owner");
  open = (
    await ok("GET", "tasks?status=open", undefined, "owner")
  ).items.filter((t) => t.title === "Weekly report");
  assert.equal(open.length, 0, "stopped after two");
  // Completing twice does not make two.
  const daily = await make({
    title: "Daily",
    dueOn: await date(0),
    recurrence: { unit: "day", every: 1, ends: { type: "never" } },
  });
  await ok("POST", `tasks/${daily.id}/complete`, undefined, "owner");
  await ok("POST", `tasks/${daily.id}/complete`, undefined, "owner");
  assert.equal(
    (await ok("GET", "tasks?status=open", undefined, "owner")).items.filter(
      (t) => t.title === "Daily",
    ).length,
    1,
  );

  // Finishing late skips dates already gone instead of piling up overdue copies.
  const late = await make({
    title: "Late daily",
    dueOn: await date(0),
    recurrence: { unit: "day", every: 1, ends: { type: "never" } },
  });
  await admin.query(
    "update public.tasks set due_on = due_on - 20 where id = $1",
    [late.id],
  );
  await ok("POST", `tasks/${late.id}/complete`, undefined, "owner");
  const lateOpen = (
    await ok("GET", "tasks?status=open", undefined, "owner")
  ).items.filter((t) => t.title === "Late daily");
  assert.deepEqual(
    lateOpen.map((t) => t.dueOn),
    [await date(0)],
  );
  // Monthly on the 31st.
  const monthly = await make({
    title: "Month end",
    dueOn: await date(0),
    recurrence: {
      unit: "month",
      every: 1,
      monthly: "date",
      ends: { type: "never" },
    },
  });
  await admin.query(
    "update public.tasks set due_on = '2027-01-31' where id = $1",
    [monthly.id],
  );
  await ok("POST", `tasks/${monthly.id}/complete`, undefined, "owner");
  assert.ok(
    (
      await admin.query(
        "select 1 from public.tasks where title = 'Month end' and completed_at is null and due_on >= '2027-02-28'",
      )
    ).rowCount === 1,
  );

  // Rescheduling from the calendar changes only the date and time, and replans the reminder.
  const rule = {
    unit: "week",
    every: 1,
    weekdays: [],
    ends: { type: "never" },
  };
  const plain = await make({
    title: "Move me",
    dueOn: await date(2),
    dueTime: "10:00",
    remindBeforeMinutes: 60,
    recurrence: rule,
  });
  const moved2 = await ok(
    "POST",
    `tasks/${plain.id}/reschedule`,
    { dueOn: await date(5), dueTime: null, expectedVersion: plain.version },
    "owner",
  );
  assert.deepEqual(
    [
      moved2.dueOn,
      moved2.dueTime,
      moved2.remindBeforeMinutes,
      moved2.snoozedUntil,
    ],
    [await date(5), null, 60, null],
  );
  assert.deepEqual(moved2.recurrence, rule, "the repeat rule is kept");
  assert.ok(
    (
      await admin.query(
        "select 1 from public.jobs where kind = 'task.remind' and status = 'queued' and payload->>'taskId' = $1 and payload->>'at' like $2",
        [plain.id, `${await date(5)}%`],
      )
    ).rowCount,
    "a reminder for the new day",
  );
  await refused(
    "POST",
    `tasks/${plain.id}/reschedule`,
    { dueOn: await date(6), dueTime: null, expectedVersion: plain.version },
    "owner",
    409,
  );
  await refused(
    "POST",
    `tasks/${plain.id}/reschedule`,
    { dueOn: null, dueTime: null, expectedVersion: moved2.version },
    "owner",
  );
  await refused(
    "POST",
    `tasks/${plain.id}/reschedule`,
    {
      dueOn: await date(6),
      dueTime: null,
      expectedVersion: moved2.version,
      title: "x",
    },
    "owner",
  );

  // Other workspaces cannot snooze these.
  await refused(
    "POST",
    `/api/workspaces/${fx.otherWorkspace}/tasks/${snoozable.id}/snooze`,
    { until },
    "owner",
    404,
  );

  console.log(
    "Reminders integration passed: planned from due date, time and offset in the workspace's zone, fired once to the assignee, ignored after moves, completion and deletion, snooze with validation, and repeating tasks that skip past dates and stop when told.",
  );
} finally {
  await fx.close();
}
