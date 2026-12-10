import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";

const fx = await startApiFixture("merge");
try {
  const { ok, refused, users, stage, admin, W } = fx;
  const company = (name, extra = {}) =>
    ok(
      "POST",
      "companies",
      { name, domain: "", industry: "", notes: "", archivedAt: null, ...extra },
      "owner",
      201,
    );
  const contact = (name, extra = {}) =>
    ok(
      "POST",
      "contacts",
      {
        name,
        email: "",
        phone: "",
        jobTitle: "",
        notes: "",
        companyId: null,
        archivedAt: null,
        ...extra,
      },
      "owner",
      201,
    );
  const deal = (title, extra = {}) =>
    ok(
      "POST",
      "deals",
      {
        title,
        companyId: null,
        contactId: null,
        ownerId: users.owner,
        amountMinor: 100,
        notes: "",
        stageId: stage("New"),
        ...extra,
      },
      "owner",
      201,
    );

  // Several emails and phones per contact.
  const ann = await contact("Ann Lee", {
    email: "ann@acme.test",
    phone: "+1 (555) 010-2000",
    methods: [
      { kind: "email", label: "home", value: "Ann.Lee@Home.test" },
      { kind: "phone", label: "mobile", value: "555 010 3000" },
    ],
  });
  assert.equal(ann.methods.length, 2);
  assert.deepEqual(
    ann.methods.map((m) => m.label),
    ["home", "mobile"],
  );
  await refused("POST", "contacts", {
    name: "X",
    email: "a@b.test",
    phone: "",
    jobTitle: "",
    notes: "",
    companyId: null,
    archivedAt: null,
    methods: [{ kind: "email", value: "A@B.test" }],
  });
  await refused("POST", "contacts", {
    name: "X",
    email: "",
    phone: "",
    jobTitle: "",
    notes: "",
    companyId: null,
    archivedAt: null,
    methods: [{ kind: "email", value: "not-an-email" }],
  });
  await refused("POST", "contacts", {
    name: "X",
    email: "",
    phone: "",
    jobTitle: "",
    notes: "",
    companyId: null,
    archivedAt: null,
    methods: [{ kind: "phone", value: "12" }],
  });
  const edited = await ok("PATCH", `contacts/${ann.id}`, {
    name: "Ann Lee",
    email: "ann@acme.test",
    phone: "+1 (555) 010-2000",
    jobTitle: "CTO",
    notes: "",
    companyId: null,
    archivedAt: null,
    expectedVersion: ann.version,
    methods: [{ kind: "email", label: "work", value: "ann@other.test" }],
  });
  assert.deepEqual(
    edited.methods.map((m) => m.value),
    ["ann@other.test"],
  );
  const untouched = await ok("PATCH", `contacts/${ann.id}`, {
    name: "Ann Lee",
    email: "ann@acme.test",
    phone: "+1 (555) 010-2000",
    jobTitle: "CTO",
    notes: "",
    companyId: null,
    archivedAt: null,
    expectedVersion: edited.version,
  });
  assert.equal(untouched.methods.length, 1, "leaving methods out keeps them");
  const found = await ok("POST", "query/contact", { q: "other.test" });
  assert.equal(
    found.items.length,
    1,
    "list search looks at further emails too",
  );

  // Warnings before creating duplicates.
  const check = (body) =>
    ok("POST", "duplicates/check", body).then((r) => r.items);
  assert.deepEqual(
    (await check({ entity: "contact", email: "ANN@acme.test" })).map(
      (i) => i.reason,
    ),
    ["Same email address"],
  );
  assert.equal(
    (await check({ entity: "contact", email: "ann@other.test" })).length,
    1,
  );
  assert.equal(
    (await check({ entity: "contact", phone: "+15550102000" })).length,
    1,
  );
  assert.equal(
    (
      await check({
        entity: "contact",
        email: "ann@acme.test",
        excludeId: ann.id,
      })
    ).length,
    0,
  );
  assert.equal(
    (await check({ entity: "contact", email: "nobody@x.test" })).length,
    0,
  );
  const acme = await company("Acme Inc.", { domain: "acme.test" });
  assert.equal(
    (await check({ entity: "company", domain: "www.ACME.test" })).length,
    1,
  );
  assert.equal(
    (await check({ entity: "company", name: "ACME, LLC" })).length,
    1,
  );
  assert.equal(
    (await check({ entity: "company", name: "Acme Robotics" })).length,
    0,
  );

  // Duplicate groups.
  const acme2 = await company("Acme Ltd", {
    domain: "www.acme.test",
    industry: "Software",
    notes: "Second record",
    custom: undefined,
  });
  await company("Totally different", { domain: "other.example" });
  const groups = (await ok("GET", "duplicates?entity=company")).items;
  assert.deepEqual(groups.map((g) => g.rule).sort(), ["name", "website"]);
  assert.ok(groups.every((g) => g.records.length === 2));
  const ann2 = await contact("A. Lee", {
    email: "ANN.LEE@home.test",
    phone: "",
    jobTitle: "Engineer",
  });
  assert.equal(
    (await ok("GET", "duplicates?entity=contact")).items.length,
    0,
    "ann's other.test no longer matches ann2's home.test",
  );
  const ann3 = await contact("Anne Lee", { email: "ann@other.test" });
  const contactGroups = (await ok("GET", "duplicates?entity=contact")).items;
  assert.equal(contactGroups.length, 1);
  assert.equal(contactGroups[0].reason, "Same email address");

  // Merge companies: relinks contacts, deals, tasks, notes, tags; timeline stays whole.
  const tag = await ok("POST", "tags", { name: "Vip" }, "owner", 201);
  const bob = await contact("Bob", {
    companyId: acme2.id,
    email: "bob@acme.test",
  });
  const bobDeal = await deal("Bob's deal", {
    companyId: acme2.id,
    contactId: bob.id,
  });
  const looseDeal = await deal("Loose", { companyId: acme2.id });
  const task = await ok(
    "POST",
    "tasks",
    {
      title: "Call Acme Ltd",
      assigneeId: users.owner,
      dueOn: null,
      dueTime: null,
      companyId: acme2.id,
    },
    "owner",
    201,
  );
  const note = await ok(
    "POST",
    `records/company/${acme2.id}/notes`,
    { kind: "call", body: "Spoke to them" },
    "owner",
    201,
  );
  await ok("PUT", `records/company/${acme2.id}/tags`, { tagIds: [tag.id] });
  const merged = await ok("POST", "duplicates/merge", {
    entity: "company",
    survivorId: acme.id,
    mergedId: acme2.id,
    pick: { industry: "merged", notes: "both" },
  });
  assert.equal(merged.survivor.industry, "Software");
  assert.equal(
    merged.survivor.domain,
    "acme.test",
    "survivor's own value kept without a choice",
  );
  assert.equal(merged.survivor.notes, "Second record");
  assert.deepEqual(
    merged.survivor.tags.map((t) => t.name),
    ["Vip"],
  );
  assert.equal((await ok("GET", `contacts/${bob.id}`)).companyId, acme.id);
  const d1 = await ok("GET", `deals/${bobDeal.id}`);
  assert.deepEqual([d1.companyId, d1.contactId], [acme.id, bob.id]);
  assert.equal((await ok("GET", `deals/${looseDeal.id}`)).companyId, acme.id);
  assert.equal(
    (
      await admin.query("select company_id from public.tasks where id = $1", [
        task.id,
      ])
    ).rows[0].company_id,
    acme.id,
  );
  assert.equal(
    (
      await admin.query("select subject_id from public.notes where id = $1", [
        note.id,
      ])
    ).rows[0].subject_id,
    acme.id,
  );
  assert.ok(
    (await ok("GET", `companies/${acme2.id}`)).archivedAt,
    "merged record is archived",
  );
  const timeline = await ok("GET", `records/company/${acme.id}/timeline`);
  const kinds = timeline.items.map((i) => i.kind);
  assert.ok(kinds.includes("merged"), "survivor logs the merge");
  assert.ok(
    kinds.filter((k) => k === "created").length === 2,
    "the merged record's own history is included",
  );
  assert.ok(
    (await ok("GET", `records/company/${acme2.id}/timeline`)).items.some(
      (i) => i.kind === "merged_into",
    ),
  );
  await refused(
    "POST",
    "duplicates/merge",
    { entity: "company", survivorId: acme.id, mergedId: acme2.id },
    "owner",
    404,
  );
  await refused("POST", "duplicates/merge", {
    entity: "company",
    survivorId: acme.id,
    mergedId: acme.id,
  });

  // Recent merges are listed while they can be undone.
  const recent = await ok("GET", "merges?entity=company");
  assert.equal(recent.items[0].id, merged.mergeId);
  assert.equal(recent.items[0].survivorId, acme.id);
  assert.ok(recent.items[0].survivorName && recent.items[0].mergedName);

  // Undo puts everything back.
  const undone = await ok("POST", `merges/${merged.mergeId}/undo`);
  assert.equal((await ok("GET", "merges?entity=company")).items.length, 0);
  assert.equal(undone.restored.archivedAt, null);
  assert.equal(undone.survivor.industry, "");
  assert.equal(undone.survivor.notes, "");
  assert.equal((await ok("GET", `contacts/${bob.id}`)).companyId, acme2.id);
  const d2 = await ok("GET", `deals/${bobDeal.id}`);
  assert.deepEqual([d2.companyId, d2.contactId], [acme2.id, bob.id]);
  assert.equal(
    (
      await admin.query("select company_id from public.tasks where id = $1", [
        task.id,
      ])
    ).rows[0].company_id,
    acme2.id,
  );
  assert.equal(
    (
      await admin.query("select subject_id from public.notes where id = $1", [
        note.id,
      ])
    ).rows[0].subject_id,
    acme2.id,
  );
  assert.deepEqual((await ok("GET", `companies/${acme.id}`)).tags, []);
  assert.deepEqual(
    (await ok("GET", `companies/${acme2.id}`)).tags.map((t) => t.name),
    ["Vip"],
  );
  await refused(
    "POST",
    `merges/${merged.mergeId}/undo`,
    undefined,
    "owner",
    409,
  );
  const timelineAfter = await ok("GET", `records/company/${acme.id}/timeline`);
  assert.equal(
    timelineAfter.items.filter((i) => i.kind === "created").length,
    1,
    "history separates again",
  );

  // Merge contacts: methods carry over; conflicting company is explained.
  const mergedContact = await ok("POST", "duplicates/merge", {
    entity: "contact",
    survivorId: ann.id,
    mergedId: ann3.id,
  });
  assert.equal(mergedContact.survivor.email, "ann@acme.test");
  assert.deepEqual(
    mergedContact.survivor.methods.map((m) => m.value),
    ["ann@other.test"],
    "ann3's duplicate address is not added twice",
  );
  const mergedContact2 = await ok("POST", "duplicates/merge", {
    entity: "contact",
    survivorId: ann.id,
    mergedId: ann2.id,
    pick: { jobTitle: "merged" },
  });
  assert.equal(mergedContact2.survivor.jobTitle, "Engineer");
  assert.deepEqual(mergedContact2.survivor.methods.map((m) => m.value).sort(), [
    "ANN.LEE@home.test",
    "ann@other.test",
  ]);
  await ok("POST", `merges/${mergedContact2.mergeId}/undo`);
  assert.deepEqual(
    (await ok("GET", `contacts/${ann.id}`)).methods.map((m) => m.value),
    ["ann@other.test"],
  );
  assert.equal((await ok("GET", `contacts/${ann.id}`)).jobTitle, "CTO");
  const carol = await contact("Carol", { companyId: acme.id });
  const dave = await contact("Dave", { companyId: acme2.id });
  await deal("Dave's deal", { companyId: acme2.id, contactId: dave.id });
  const conflict = await refused(
    "POST",
    "duplicates/merge",
    { entity: "contact", survivorId: carol.id, mergedId: dave.id },
    "owner",
    409,
  );
  assert.match(conflict.message, /different company/);
  assert.equal(
    (await ok("GET", `contacts/${dave.id}`)).archivedAt,
    null,
    "a refused merge changes nothing",
  );

  // Merges expire after a week.
  await admin.query(
    "update public.merges set merged_at = merged_at - interval '8 days' where id = $1",
    [mergedContact.mergeId],
  );
  await refused(
    "POST",
    `merges/${mergedContact.mergeId}/undo`,
    undefined,
    "owner",
    409,
  );
  await refused(
    "POST",
    `merges/${mergedContact.mergeId}/undo`,
    undefined,
    "other",
    404,
  );

  // Bulk actions with per-record results.
  const t1 = await ok("POST", "tags", { name: "Q1" }, "owner", 201);
  const d = [await deal("B1"), await deal("B2"), await deal("B3")];
  const ids = d.map((x) => x.id);
  const tagged = await ok(
    "POST",
    "bulk/deal",
    { selection: { ids }, action: { type: "add_tag", tagId: t1.id } },
    "member",
  );
  assert.deepEqual(
    [tagged.requested, tagged.changed, tagged.failed],
    [3, 3, 0],
  );
  const again = await ok("POST", "bulk/deal", {
    selection: { ids },
    action: { type: "add_tag", tagId: t1.id },
  });
  assert.deepEqual([again.changed, again.unchanged], [0, 3]);
  const owner = await ok("POST", "bulk/deal", {
    selection: { ids },
    action: { type: "set_owner", ownerId: users.member },
  });
  assert.equal(owner.changed, 3);
  assert.equal((await ok("GET", `deals/${ids[0]}`)).ownerId, users.member);
  // A record that cannot change is reported, the others still change.
  const badOwner = await ok("POST", "bulk/deal", {
    selection: { ids },
    action: { type: "set_owner", ownerId: users.other },
  });
  assert.deepEqual([badOwner.changed, badOwner.failed], [0, 3]);
  assert.match(badOwner.results[0].error, /member of this workspace/);
  assert.equal(
    (await ok("GET", `deals/${ids[0]}`)).ownerId,
    users.member,
    "failures change nothing",
  );
  const stageMove = await ok("POST", "bulk/deal", {
    selection: { ids },
    action: { type: "move_stage", stageId: stage("Qualified") },
  });
  assert.equal(stageMove.changed, 3);
  assert.equal(
    (await ok("GET", `deals/${ids[1]}`)).stageId,
    stage("Qualified"),
  );
  const activities = (
    await ok("GET", `records/deal/${ids[0]}/timeline`)
  ).items.filter((i) => i.payload.batchId === stageMove.batchId);
  assert.equal(
    activities.length,
    1,
    "each record logs the batch it was part of",
  );
  await ok("POST", "bulk/deal", {
    selection: { ids: [ids[0]] },
    action: { type: "archive" },
  });
  assert.ok((await ok("GET", `deals/${ids[0]}`)).archivedAt);
  const restored = await ok("POST", "bulk/deal", {
    selection: { ids },
    action: { type: "restore" },
  });
  assert.deepEqual([restored.changed, restored.unchanged], [1, 2]);
  await refused("POST", "bulk/company", {
    selection: { ids: [acme.id] },
    action: { type: "set_owner", ownerId: null },
  });

  // Custom fields in bulk, and whole-filter selections.
  await ok(
    "POST",
    "custom-fields",
    {
      entity: "deal",
      label: "Priority",
      type: "choice",
      options: { choices: [{ label: "High" }, { label: "Low" }] },
      required: false,
    },
    "owner",
    201,
  );
  const setField = await ok("POST", "bulk/deal", {
    selection: { ids },
    action: { type: "set_field", key: "priority", value: "high" },
  });
  assert.equal(setField.changed, 3);
  const bad = await ok("POST", "bulk/deal", {
    selection: { ids },
    action: { type: "set_field", key: "priority", value: "huge" },
  });
  assert.equal(bad.failed, 3);
  const byFilter = await ok("POST", "bulk/deal", {
    selection: {
      filter: { field: "custom.priority", op: "is", value: "high" },
    },
    action: { type: "set_field", key: "priority", value: "low" },
  });
  assert.equal(byFilter.requested, 3);
  assert.equal(byFilter.changed, 3);
  const count = await ok("POST", "query/deal", {
    filter: { field: "custom.priority", op: "is", value: "low" },
    limit: 1,
  });
  assert.equal(
    count.total,
    3,
    "the count shown before confirming matches what is changed",
  );
  const removed = await ok("POST", "bulk/deal", {
    selection: { filter: { field: "tags", op: "has_any", value: [t1.id] } },
    action: { type: "remove_tag", tagId: t1.id },
  });
  assert.equal(removed.changed, 3);
  await refused("POST", "bulk/deal", {
    selection: { ids: [] },
    action: { type: "archive" },
  });
  await refused("POST", "bulk/deal", {
    selection: { ids },
    action: { type: "explode" },
  });
  await refused(
    "POST",
    "bulk/deal",
    { selection: { ids }, action: { type: "archive" } },
    "other",
    404,
  );
  assert.equal(
    (
      await admin.query(
        "select count(*)::int n from public.merges where workspace_id <> $1",
        [W],
      )
    ).rows[0].n,
    0,
  );

  console.log(
    "Merge, duplicates and bulk integration passed: several emails and phones, duplicate warnings and groups, company and contact merges with every link moved, a whole timeline, undo, refused merges, expiry, and bulk actions with per-record results, filter selections and batch history.",
  );
} finally {
  await fx.close();
}
