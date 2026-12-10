import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";

const fx = await startApiFixture("transfer");
try {
  const { ok, refused, call, admin, W, otherWorkspace, users, stage } = fx;
  const inOther = (path) => `/api/workspaces/${otherWorkspace}/${path}`;

  // A workspace with a bit of everything.
  await ok(
    "POST",
    "custom-fields",
    {
      entity: "company",
      label: "Segment",
      type: "choice",
      options: { choices: [{ label: "SMB" }, { label: "Enterprise" }] },
    },
    "owner",
    201,
  );
  await ok(
    "POST",
    "custom-fields",
    { entity: "deal", label: "Account manager", type: "user" },
    "owner",
    201,
  );
  const tag = await ok(
    "POST",
    "tags",
    { name: "Hot", color: "red" },
    "owner",
    201,
  );
  const acme = await ok(
    "POST",
    "companies",
    {
      name: "Acme",
      domain: "acme.test",
      industry: "",
      notes: "",
      archivedAt: null,
      custom: { segment: "smb" },
    },
    "owner",
    201,
  );
  const ann = await ok(
    "POST",
    "contacts",
    {
      name: "Ann",
      email: "ann@acme.test",
      phone: "",
      jobTitle: "",
      notes: "",
      companyId: acme.id,
      archivedAt: null,
      methods: [{ kind: "email", label: "home", value: "ann@home.test" }],
    },
    "owner",
    201,
  );
  const archivedCo = await ok(
    "POST",
    "companies",
    {
      name: "Old Co",
      domain: "",
      industry: "",
      notes: "",
      archivedAt: new Date().toISOString(),
    },
    "owner",
    201,
  );
  const deal = await ok(
    "POST",
    "deals",
    {
      title: "Big",
      companyId: acme.id,
      contactId: ann.id,
      ownerId: users.member,
      amountMinor: 250000,
      notes: "n",
      stageId: stage("Qualified"),
      expectedCloseOn: "2027-06-01",
      custom: { account_manager: users.member },
    },
    "owner",
    201,
  );
  await ok("PUT", `records/deal/${deal.id}/tags`, { tagIds: [tag.id] });
  await ok(
    "POST",
    "tasks",
    {
      title: "Send quote",
      assigneeId: users.member,
      dueOn: "2027-01-05",
      dueTime: "09:30",
      dealId: deal.id,
    },
    "owner",
    201,
  );
  const note = await ok(
    "POST",
    `records/deal/${deal.id}/notes`,
    { kind: "call", body: "Spoke to Ann" },
    "owner",
    201,
  );
  await ok("PATCH", `notes/${note.id}`, { pinned: true });
  await ok(
    "POST",
    "views",
    {
      entity: "company",
      name: "Everyone",
      shared: true,
      isDefault: true,
      config: { sort: [], columns: [] },
    },
    "owner",
    201,
  );
  await ok(
    "POST",
    "views",
    { entity: "company", name: "Mine", config: { sort: [], columns: [] } },
    "owner",
    201,
  );

  // Export is for admins and is plain JSON.
  await refused("GET", "export/workspace", undefined, "member", 403);
  await refused("GET", "export/workspace", undefined, "other", 404);
  const exported = await call("GET", "export/workspace");
  assert.equal(exported.statusCode, 200);
  assert.match(
    exported.headers["content-disposition"],
    /corecrm-workspace\.json/,
  );
  const file = exported.json();
  assert.equal(file.format, "corecrm-workspace");
  assert.equal(
    file.tables.companies.length,
    2,
    "archived records are included",
  );
  assert.ok(file.tables.activities.length >= 5);

  // Import goes into an empty workspace only, as an admin, and says what it loaded.
  await refused("POST", inOther("import/workspace"), file, "member", 404);
  await refused(
    "POST",
    inOther("import/workspace"),
    { format: "other", version: 1 },
    "other",
    400,
  );
  const result = await ok("POST", inOther("import/workspace"), file, "other");
  assert.equal(result.imported.companies, 2);
  assert.equal(result.imported.deals, 1);
  const refusal = await refused(
    "POST",
    inOther("import/workspace"),
    file,
    "other",
    409,
  );
  assert.match(refusal.message, /empty workspace/);
  await refused("POST", "import/workspace", file, "owner", 409);

  // Same shape in the new workspace, with new ids and everything still linked.
  const count = async (table, workspace) =>
    (
      await admin.query(
        `select count(*)::int n from public.${table} where workspace_id = $1`,
        [workspace],
      )
    ).rows[0].n;
  for (const table of [
    "companies",
    "contacts",
    "contact_methods",
    "deals",
    "tasks",
    "notes",
    "tags",
    "record_tags",
    "custom_fields",
    "activities",
  ])
    assert.equal(
      await count(table, otherWorkspace),
      await count(table, W),
      table,
    );
  const companies = (
    await ok(
      "POST",
      inOther("query/company"),
      { archived: "include", sort: [{ field: "name", dir: "asc" }] },
      "other",
    )
  ).items;
  assert.deepEqual(
    companies.map((c) => c.name),
    ["Acme", "Old Co"],
  );
  assert.ok(companies[1].archivedAt);
  assert.notEqual(companies[0].id, acme.id);
  assert.deepEqual(companies[0].custom, { segment: "smb" });
  const contact = (await ok("POST", inOther("query/contact"), {}, "other"))
    .items[0];
  assert.equal(contact.companyId, companies[0].id);
  assert.deepEqual(
    contact.methods.map((m) => m.value),
    ["ann@home.test"],
  );
  const pipelines = (await ok("GET", inOther("pipelines"), undefined, "other"))
    .items;
  const importedDeal = (await ok("POST", inOther("query/deal"), {}, "other"))
    .items[0];
  assert.equal(importedDeal.title, "Big");
  assert.equal(importedDeal.amountMinor, 250000);
  assert.equal(importedDeal.expectedCloseOn, "2027-06-01");
  assert.equal(importedDeal.companyId, companies[0].id);
  assert.equal(importedDeal.contactId, contact.id);
  assert.equal(importedDeal.ownerId, users.other, "people become the importer");
  assert.equal(importedDeal.custom.account_manager, users.other);
  assert.deepEqual(
    importedDeal.tags.map((t) => t.name),
    ["Hot"],
  );
  assert.equal(importedDeal.nextTask.title, "Send quote");
  assert.equal(importedDeal.nextTask.dueTime, "09:30");
  const stageNames = pipelines.flatMap((p) => p.stages.map((s) => s.name));
  assert.ok(stageNames.includes("Qualified"));
  const timeline = await ok(
    "GET",
    inOther(`records/deal/${importedDeal.id}/timeline`),
    undefined,
    "other",
  );
  assert.equal(timeline.pinned[0].body, "Spoke to Ann");
  assert.ok(timeline.items.some((i) => i.kind === "created"));
  assert.ok(timeline.items.some((i) => i.kind === "task_created"));
  const views = (
    await ok("GET", inOther("views?entity=company"), undefined, "other")
  ).items;
  assert.deepEqual(
    views.map((v) => v.name),
    ["Everyone"],
    "personal views stay with their owner",
  );
  assert.equal(
    (await ok("GET", "companies/" + acme.id)).name,
    "Acme",
    "the source is untouched",
  );

  console.log(
    "Workspace export and import integration passed: admin-only JSON export, empty-workspace import with new ids, links, custom fields, tags, tasks, notes, timeline and shared views preserved, and refusals.",
  );
} finally {
  await fx.close();
}
