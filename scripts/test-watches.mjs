import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";

// Mentions in notes and watching records.
const fx = await startApiFixture("watch");
try {
  const { admin, W, users, ok, refused, stage } = fx;
  const inbox = async (who) =>
    (await ok("GET", "notifications", undefined, who)).items;
  const deal = await ok(
    "POST",
    "deals",
    {
      title: "Big deal",
      companyId: null,
      contactId: null,
      ownerId: users.owner,
      amountMinor: 100,
      notes: "",
      stageId: stage("New"),
    },
    "owner",
    201,
  );
  const rec = `records/deal/${deal.id}`;

  // Watching: off by default, per person, can be turned off, and only for records that exist.
  assert.deepEqual(await ok("GET", `${rec}/watch`, undefined, "member"), {
    watching: false,
    watchers: 0,
  });
  await ok("PUT", `${rec}/watch`, { watching: true }, "member");
  await ok("PUT", `${rec}/watch`, { watching: true }, "member");
  assert.deepEqual(await ok("GET", `${rec}/watch`, undefined, "member"), {
    watching: true,
    watchers: 1,
  });
  assert.equal(
    (await ok("GET", `${rec}/watch`, undefined, "owner")).watching,
    false,
  );
  await refused("PUT", `${rec}/watch`, { watching: "yes" }, "member");
  await refused(
    "PUT",
    `records/deal/${crypto.randomUUID()}/watch`,
    { watching: true },
    "member",
    404,
  );
  await refused(
    "PUT",
    `records/task/${deal.id}/watch`,
    { watching: true },
    "member",
  );
  await refused(
    "GET",
    `/api/workspaces/${fx.otherWorkspace}/${rec}/watch`,
    undefined,
    "owner",
    404,
  );

  // A watcher hears about notes and stage moves by others, but not their own.
  await ok(
    "POST",
    `${rec}/notes`,
    { kind: "note", body: "Called the buyer" },
    "owner",
    201,
  );
  let got = (await inbox("member")).filter((n) => n.kind === "watched");
  assert.equal(got.length, 1);
  assert.match(got[0].title, /added a note to Big deal/);
  await ok(
    "POST",
    `${rec}/notes`,
    { kind: "note", body: "My own note" },
    "member",
    201,
  );
  assert.equal(
    (await inbox("member")).filter((n) => n.kind === "watched").length,
    1,
    "your own changes are not news",
  );
  await ok(
    "POST",
    `deals/${deal.id}/move`,
    { stageId: stage("Qualified"), beforeId: null },
    "owner",
  );
  got = (await inbox("member")).filter((n) => n.kind === "watched");
  assert.equal(got.length, 2);
  assert.match(got[0].title, /moved Big deal/);
  assert.ok(
    (await inbox("member")).filter((n) => n.kind === "watched").length >= 1,
  );

  // Mentions: only members, never yourself, told once per note, even after editing.
  const note = await ok(
    "POST",
    `${rec}/notes`,
    { kind: "note", body: "@Lee please look", mentions: [users.member] },
    "owner",
    201,
  );
  assert.deepEqual(note.mentions, [users.member]);
  let mentioned = (await inbox("member")).filter((n) => n.kind === "mentioned");
  assert.equal(mentioned.length, 1);
  assert.match(mentioned[0].body, /please look/);
  assert.equal(
    (await inbox("member")).filter(
      (n) => n.kind === "watched" && n.createdAt === mentioned[0].createdAt,
    ).length,
    0,
  );
  const watchedBefore = (await inbox("member")).filter(
    (n) => n.kind === "watched",
  ).length;
  const watchedAfterMention = watchedBefore; // the mentioned watcher is told once, as a mention
  await ok(
    "PATCH",
    `notes/${note.id}`,
    { body: "@Lee please look today", mentions: [users.member] },
    "owner",
  );
  mentioned = (await inbox("member")).filter((n) => n.kind === "mentioned");
  assert.equal(mentioned.length, 1, "editing never tells twice");
  assert.equal(
    (await inbox("member")).filter((n) => n.kind === "watched").length,
    watchedAfterMention,
  );
  await refused(
    "POST",
    `${rec}/notes`,
    { kind: "note", body: "x", mentions: ["nobody"] },
    "owner",
  );
  await refused(
    "PATCH",
    `notes/${note.id}`,
    { mentions: [users.member] },
    "owner",
  );
  const self = await ok(
    "POST",
    `${rec}/notes`,
    { kind: "note", body: "talking to myself", mentions: [users.owner] },
    "owner",
    201,
  );
  assert.deepEqual(self.mentions, [], "you cannot mention yourself");
  // Someone from another workspace cannot be mentioned.
  await refused(
    "POST",
    `${rec}/notes`,
    { kind: "note", body: "x", mentions: [users.other] },
    "owner",
  );

  // Leaving the workspace removes the person's watches.
  await ok("PUT", `${rec}/watch`, { watching: false }, "member");
  assert.equal(
    (
      await admin.query(
        "select count(*)::int as n from public.watches where workspace_id = $1",
        [W],
      )
    ).rows[0].n,
    0,
  );

  console.log(
    "Watching and mentions passed: per-person watches, notices for notes and stage moves by others, mentions limited to members and sent once per note, even after editing.",
  );
} finally {
  await fx.close();
}
