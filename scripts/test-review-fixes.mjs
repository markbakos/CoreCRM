import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";

// Regression cases found in the 1.2 milestone review.
const fx = await startApiFixture("reviewfix");
try {
  const { ok, refused, users, stage } = fx;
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

  const patchCompany = (record, extra) =>
    ok("PATCH", `companies/${record.id}`, {
      name: record.name,
      domain: record.domain,
      industry: record.industry,
      notes: record.notes,
      archivedAt: null,
      ...extra,
      expectedVersion: record.version,
    });

  // A field named like an object property is just a field.
  await ok(
    "POST",
    "custom-fields",
    { entity: "company", label: "Constructor", type: "text" },
    "owner",
    201,
  );
  const odd = await company("Odd", { custom: { constructor: "x" } });
  assert.equal(odd.custom.constructor, "x");
  await patchCompany(odd, { name: "Odd 2" });

  // An archived choice that a record still holds does not block saving it.
  const level = await ok(
    "POST",
    "custom-fields",
    {
      entity: "company",
      label: "Level",
      type: "choice",
      options: { choices: [{ label: "Old" }, { label: "New" }] },
    },
    "owner",
    201,
  );
  const held = await company("Held", { custom: { level: "old" } });
  await ok("PATCH", `custom-fields/${level.id}`, {
    options: {
      choices: [
        { id: "old", label: "Old", archived: true },
        { id: "new", label: "New" },
      ],
    },
    expectedVersion: level.version,
  });
  const renamed = await patchCompany(held, {
    name: "Held 2",
    custom: { level: "old" },
  });
  assert.equal(renamed.custom.level, "old");

  // A field made required later does not block edits of other fields.
  const must = await ok(
    "POST",
    "custom-fields",
    { entity: "company", label: "Must", type: "text" },
    "owner",
    201,
  );
  await ok("PATCH", `custom-fields/${must.id}`, {
    required: true,
    expectedVersion: must.version,
  });
  const other = await patchCompany(renamed, { custom: { constructor: "y" } });
  assert.equal(other.custom.constructor, "y");

  // Undoing a company merge keeps a deal contact changed in between.
  const keep = await company("Keep Co", { custom: { must: "x" } });
  const gone = await company("Gone Co", { custom: { must: "x" } });
  const c1 = await contact("C One", { companyId: gone.id });
  const c2 = await contact("C Two", { companyId: keep.id });
  const deal = await ok(
    "POST",
    "deals",
    {
      title: "Deal",
      companyId: gone.id,
      contactId: c1.id,
      ownerId: users.owner,
      amountMinor: 100,
      notes: "",
      stageId: stage("New"),
    },
    "owner",
    201,
  );
  const merged = await ok("POST", "duplicates/merge", {
    entity: "company",
    survivorId: keep.id,
    mergedId: gone.id,
    pick: {},
  });
  const current = await ok("GET", `deals/${deal.id}`);
  await ok("PATCH", `deals/${deal.id}`, {
    title: current.title,
    companyId: current.companyId,
    contactId: c2.id,
    ownerId: current.ownerId,
    amountMinor: current.amountMinor,
    currency: current.currency,
    expectedCloseOn: null,
    closeReason: null,
    notes: "",
    archivedAt: null,
    expectedVersion: current.version,
  });
  await ok("POST", `merges/${merged.mergeId}/undo`);
  assert.equal(
    (await ok("GET", `deals/${deal.id}`)).contactId,
    c2.id,
    "the later contact change survives the undo",
  );

  // An update import row that matches two records is held back.
  await contact("Dup One", { email: "dup@x.test" });
  await contact("Dup Two", {
    email: "other@x.test",
    methods: [{ kind: "email", label: "home", value: "dup@x.test" }],
  });
  const report = await ok("POST", "imports/contacts", {
    dryRun: true,
    duplicates: "skip",
    mode: "update",
    rows: [
      {
        name: "Dup",
        email: "dup@x.test",
        phone: "",
        jobTitle: "",
        notes: "",
        companyName: "",
        emails: [],
        phones: [],
        custom: {},
      },
    ],
  });
  assert.equal(report.update, 0);
  assert.equal(report.duplicate, 1);

  // The CSV export carries custom fields and tags.
  const exported = (
    await fx.call("GET", "exports/companies", undefined, "owner")
  ).body;
  assert.ok(exported.split("\r\n")[0].includes("Level"), "custom field column");
  assert.ok(exported.split("\r\n")[0].endsWith("Tags"), "tags column");
  assert.ok(exported.includes("Old"), "choice shown by its label");

  // A saved view exports only what it shows.
  const only = await ok(
    "POST",
    "views",
    {
      entity: "company",
      name: "Just Held",
      config: {
        filter: { field: "name", op: "contains", value: "Held" },
        sort: [],
        columns: [],
        archived: "exclude",
      },
    },
    "owner",
    201,
  );
  const part = (
    await fx.call(
      "GET",
      `exports/companies?viewId=${only.id}`,
      undefined,
      "owner",
    )
  ).body;
  assert.ok(
    part.includes("Held 2") && !part.includes("Keep Co"),
    "view export",
  );

  // A huge nested filter is refused, not a server error.
  let deep = { field: "name", op: "contains", value: "a" };
  for (let i = 0; i < 20000; i++) deep = { op: "and", items: [deep] };
  await refused("POST", "query/company", { filter: deep }, "owner", 400);

  // Bulk tagging with a tag that does not exist is reported per record, not applied.
  const none = await ok("POST", "bulk/company", {
    selection: { ids: [odd.id] },
    action: { type: "add_tag", tagId: "00000000-0000-4000-8000-000000000000" },
  });
  assert.equal(none.failed, 1);

  console.log("Review regression checks passed.");
} finally {
  await fx.close();
}
