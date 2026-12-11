import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";

// The calendar range and the private subscription feed.
const fx = await startApiFixture("cal");
try {
  const { admin, W, users, ok, refused, stage, app } = fx;
  const date = async (n) =>
    (await admin.query("select (current_date + $1::int)::text as d", [n]))
      .rows[0].d;
  const task = (title, extra) =>
    ok(
      "POST",
      "tasks",
      {
        title,
        assigneeId: users.member,
        dueOn: null,
        dueTime: null,
        companyId: null,
        contactId: null,
        dealId: null,
        ...extra,
      },
      "owner",
      201,
    );
  const mine = await task("Mine at ten", {
    dueOn: await date(2),
    dueTime: "10:00",
  });
  await task("Theirs", { dueOn: await date(2), assigneeId: users.owner });
  await task("Outside", { dueOn: await date(40) });
  const done = await task("Done thing", { dueOn: await date(3) });
  await ok("POST", `tasks/${done.id}/complete`, undefined, "owner");
  await ok(
    "POST",
    "deals",
    {
      title: "Closing soon",
      companyId: null,
      contactId: null,
      ownerId: users.member,
      amountMinor: 5000,
      notes: "",
      stageId: stage("New"),
      expectedCloseOn: await date(4),
    },
    "owner",
    201,
  );
  const range = `calendar?from=${await date(0)}&to=${await date(10)}`;

  // Range: my items by default, everyone's on request, bounded in size, and not across workspaces.
  const own = await ok("GET", range, undefined, "member");
  assert.deepEqual(
    own.tasks.map((t) => t.title),
    ["Mine at ten", "Done thing"],
  );
  assert.equal(own.tasks[0].dueTime, "10:00");
  assert.ok(own.tasks[1].completedAt, "finished tasks stay visible");
  assert.deepEqual(
    own.deals.map((d) => d.title),
    ["Closing soon"],
  );
  assert.deepEqual(
    (await ok("GET", `${range}&who=all`, undefined, "member")).tasks
      .map((t) => t.title)
      .sort(),
    ["Done thing", "Mine at ten", "Theirs"],
  );
  assert.equal(
    (await ok("GET", range, undefined, "owner")).deals.length,
    0,
    "deals are listed for their owner",
  );
  await refused(
    "GET",
    `calendar?from=${await date(0)}&to=${await date(100)}`,
    undefined,
    "member",
  );
  await refused(
    "GET",
    `calendar?from=${await date(5)}&to=${await date(0)}`,
    undefined,
    "member",
  );
  await refused("GET", "calendar?from=soon&to=later", undefined, "member");
  await refused(
    "GET",
    `/api/workspaces/${fx.otherWorkspace}/${range}`,
    undefined,
    "member",
    404,
  );

  // The feed: off until asked for, one link per person, only a hash kept, replaceable, removable.
  assert.deepEqual(await ok("GET", "calendar-feed", undefined, "member"), {
    enabled: false,
  });
  const feed = (url) =>
    app.inject({ method: "GET", url: url.replace(/^https?:\/\/[^/]+/, "") });
  assert.equal((await feed("/api/calendar.ics")).statusCode, 404);
  assert.equal((await feed("/api/calendar.ics?token=short")).statusCode, 404);
  assert.equal(
    (await feed(`/api/calendar.ics?token=${"x".repeat(43)}`)).statusCode,
    404,
  );
  const link = await ok("POST", "calendar-feed", undefined, "member");
  assert.match(link.url, /\/api\/calendar\.ics\?token=[\w-]{43}$/);
  assert.equal(
    (await ok("GET", "calendar-feed", undefined, "member")).enabled,
    true,
  );
  assert.equal(
    (await ok("GET", "calendar-feed", undefined, "owner")).enabled,
    false,
    "per person",
  );
  const stored = (
    await admin.query(
      "select ics_token_hash from public.user_settings where user_id = $1",
      [users.member],
    )
  ).rows[0].ics_token_hash;
  assert.ok(stored && !link.url.includes(stored) && stored.length === 64);

  const response = await feed(link.url);
  assert.equal(response.statusCode, 200);
  assert.match(response.headers["content-type"], /^text\/calendar/);
  assert.match(response.headers["cache-control"], /private/);
  const text = response.body;
  assert.match(text, /^BEGIN:VCALENDAR\r\n/);
  assert.match(text, /SUMMARY:Mine at ten/);
  assert.match(text, /SUMMARY:Expected close: Closing soon/);
  assert.match(text, /STATUS:CANCELLED/, "finished tasks are marked");
  assert.doesNotMatch(text, /Theirs/, "only the person's own tasks");
  assert.match(text, /DTSTART:\d{8}T\d{6}Z/);
  assert.match(text, /DTSTART;VALUE=DATE:\d{8}/);

  const replaced = await ok("POST", "calendar-feed", undefined, "member");
  assert.notEqual(replaced.url, link.url);
  assert.equal(
    (await feed(link.url)).statusCode,
    404,
    "the old link stops working at once",
  );
  assert.equal((await feed(replaced.url)).statusCode, 200);
  await ok("DELETE", "calendar-feed", undefined, "member", 204);
  assert.equal((await feed(replaced.url)).statusCode, 404);
  assert.deepEqual(await ok("GET", "calendar-feed", undefined, "member"), {
    enabled: false,
  });
  void W;

  console.log(
    "Calendar passed: range of tasks and deal close dates (mine or everyone's, bounded), and a private subscription feed that is hashed, per person, replaceable, removable and never shows others' tasks.",
  );
} finally {
  await fx.close();
}
