import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";

const fx = await startApiFixture("fields");
try {
  const { ok, refused, call, W, users, admin, stage } = fx;

  // Only admins define fields.
  await refused(
    "POST",
    "custom-fields",
    { entity: "company", label: "Segment", type: "text" },
    "member",
    403,
  );

  const segment = await ok(
    "POST",
    "custom-fields",
    {
      entity: "company",
      label: "Segment",
      type: "choice",
      options: {
        choices: [{ label: "SMB" }, { label: "Enterprise", color: "blue" }],
      },
      required: true,
    },
    "owner",
    201,
  );
  assert.equal(segment.key, "segment");
  assert.deepEqual(
    segment.options.choices.map((c) => c.id),
    ["smb", "enterprise"],
  );
  const renewal = await ok(
    "POST",
    "custom-fields",
    { entity: "company", label: "Contract end", type: "date" },
    "owner",
    201,
  );
  const seats = await ok(
    "POST",
    "custom-fields",
    {
      entity: "company",
      label: "Seats",
      type: "number",
      options: { decimals: 0 },
    },
    "owner",
    201,
  );
  const vip = await ok(
    "POST",
    "custom-fields",
    { entity: "company", label: "VIP", type: "checkbox", defaultValue: false },
    "owner",
    201,
  );
  const dealRegion = await ok(
    "POST",
    "custom-fields",
    {
      entity: "deal",
      label: "Region",
      type: "multichoice",
      options: { choices: [{ label: "EU" }, { label: "US" }] },
    },
    "owner",
    201,
  );
  const owner = await ok(
    "POST",
    "custom-fields",
    { entity: "contact", label: "Account manager", type: "user" },
    "owner",
    201,
  );
  assert.equal(renewal.position, 1);
  await refused(
    "POST",
    "custom-fields",
    { entity: "company", label: "Again", key: "segment", type: "text" },
    "owner",
    409,
  );
  await refused("POST", "custom-fields", {
    entity: "company",
    label: "Bad",
    type: "choice",
    options: {},
  });
  await refused("POST", "custom-fields", {
    entity: "company",
    label: "X",
    type: "text",
    key: "9bad",
  });

  // Records validate against the definitions.
  const company = (extra = {}) => ({
    name: "Acme",
    domain: "acme.test",
    industry: "",
    notes: "",
    archivedAt: null,
    ...extra,
  });
  await refused(
    "POST",
    "companies",
    company({ custom: { seats: 3 } }),
    "owner",
    400,
  ); // segment is required
  await refused("POST", "companies", company({ custom: { segment: "nope" } }));
  await refused(
    "POST",
    "companies",
    company({ custom: { segment: "smb", unknown: 1 } }),
  );
  await refused(
    "POST",
    "companies",
    company({ custom: { segment: "smb", contract_end: "2027-02-30" } }),
  );
  await refused(
    "POST",
    "companies",
    company({ custom: { segment: "smb", seats: "many" } }),
  );
  const acme = await ok(
    "POST",
    "companies",
    company({
      custom: { segment: "smb", seats: 12.7, contract_end: "2027-03-01" },
    }),
    "owner",
    201,
  );
  assert.deepEqual(acme.custom, {
    segment: "smb",
    seats: 13,
    contract_end: "2027-03-01",
    vip: false,
  });
  assert.deepEqual(acme.tags, []);

  // Updating without `custom` keeps values; with it, replaces active ones and logs changes.
  const kept = await ok("PATCH", `companies/${acme.id}`, {
    ...company({ name: "Acme Inc" }),
    expectedVersion: acme.version,
  });
  assert.deepEqual(kept.custom, acme.custom);
  const changed = await ok("PATCH", `companies/${acme.id}`, {
    ...company({
      name: "Acme Inc",
      custom: { segment: "enterprise", seats: 13, vip: true },
    }),
    expectedVersion: kept.version,
  });
  // Fields left out stay as they were; null clears one.
  assert.deepEqual(changed.custom, {
    segment: "enterprise",
    seats: 13,
    vip: true,
    contract_end: "2027-03-01",
  });
  const timeline = await ok("GET", `records/company/${acme.id}/timeline`);
  const fieldEvents = timeline.items
    .filter((i) => i.kind === "field_changed")
    .map((i) => i.payload.label)
    .sort();
  assert.deepEqual(fieldEvents, ["Segment", "VIP"]);

  // Choices cannot disappear while a field exists; archiving hides a field but keeps its values.
  await refused("PATCH", `custom-fields/${segment.id}`, {
    options: { choices: [{ id: "smb", label: "SMB" }] },
    expectedVersion: segment.version,
  });
  const renamed = await ok("PATCH", `custom-fields/${segment.id}`, {
    label: "Customer segment",
    options: {
      choices: [
        { id: "smb", label: "Small", archived: true },
        { id: "enterprise", label: "Enterprise" },
        { label: "Mid-market" },
      ],
    },
    expectedVersion: segment.version,
  });
  assert.equal(renamed.options.choices.at(-1).id, "mid_market");
  await refused(
    "PATCH",
    `custom-fields/${segment.id}`,
    { label: "x", expectedVersion: segment.version },
    "owner",
    409,
  );
  await refused("PATCH", `custom-fields/${segment.id}`, {
    type: "text",
    expectedVersion: renamed.version,
  });
  const longer = await ok(
    "PATCH",
    `custom-fields/${(await ok("POST", "custom-fields", { entity: "deal", label: "Why", type: "text" }, "owner", 201)).id}`,
    { type: "longtext", expectedVersion: 1 },
  );
  assert.equal(longer.type, "longtext");
  const archivedSeats = await ok("PATCH", `custom-fields/${seats.id}`, {
    archivedAt: new Date().toISOString(),
    expectedVersion: seats.version,
  });
  assert.ok(archivedSeats.archivedAt);
  await refused("PATCH", `companies/${acme.id}`, {
    ...company({ name: "Acme Inc", custom: { seats: 99 } }),
    expectedVersion: changed.version,
  });
  await refused("PATCH", `companies/${acme.id}`, {
    ...company({ name: "Acme Inc", custom: { segment: null } }),
    expectedVersion: changed.version,
  });
  const afterArchive = await ok("PATCH", `companies/${acme.id}`, {
    ...company({ name: "Acme Inc", custom: { vip: true } }),
    expectedVersion: changed.version,
  });
  assert.equal(afterArchive.custom.seats, 13, "archived field keeps its value");
  const listed = (await ok("GET", "custom-fields?entity=company")).items.map(
    (f) => f.key,
  );
  assert.ok(!listed.includes("seats"));
  assert.ok(
    (
      await ok("GET", "custom-fields?entity=company&archived=include")
    ).items.some((f) => f.key === "seats"),
  );

  // Order, limits on pinned, deals and people fields.
  await ok(
    "POST",
    "custom-fields/order",
    { entity: "company", ids: [vip.id, renewal.id] },
    "owner",
    204,
  );
  assert.deepEqual(
    (await ok("GET", "custom-fields?entity=company")).items.map((f) => f.key),
    ["vip", "contract_end", "segment"],
  );
  // Reordering is a change, so versions move on; read them again.
  const current = Object.fromEntries(
    (await ok("GET", "custom-fields?entity=company")).items.map((f) => [
      f.key,
      f,
    ]),
  );
  await ok("PATCH", `custom-fields/${vip.id}`, {
    pinned: true,
    expectedVersion: current.vip.version,
  });
  await ok("PATCH", `custom-fields/${renewal.id}`, {
    pinned: true,
    expectedVersion: current.contract_end.version,
  });
  const third = await ok(
    "POST",
    "custom-fields",
    { entity: "company", label: "Third", type: "text" },
    "owner",
    201,
  );
  await refused(
    "PATCH",
    `custom-fields/${third.id}`,
    { pinned: true, expectedVersion: third.version },
    "owner",
    409,
  );
  const contact = await ok(
    "POST",
    "contacts",
    {
      name: "Ann",
      email: "",
      phone: "",
      jobTitle: "",
      notes: "",
      companyId: null,
      archivedAt: null,
      custom: { account_manager: users.member },
    },
    "owner",
    201,
  );
  assert.equal(contact.custom.account_manager, users.member);
  await refused("POST", "contacts", {
    name: "Bob",
    email: "",
    phone: "",
    jobTitle: "",
    notes: "",
    companyId: null,
    archivedAt: null,
    custom: { account_manager: users.other },
  });
  const deal = await ok(
    "POST",
    "deals",
    {
      title: "Big",
      companyId: null,
      contactId: null,
      ownerId: users.owner,
      amountMinor: 100,
      notes: "",
      stageId: stage("New"),
      custom: { region: ["eu", "us", "eu"] },
    },
    "owner",
    201,
  );
  assert.deepEqual(deal.custom, { region: ["eu", "us"] });
  await refused("POST", "deals", {
    title: "Bad",
    companyId: null,
    contactId: null,
    ownerId: users.owner,
    amountMinor: 100,
    notes: "",
    stageId: stage("New"),
    custom: { region: ["mars"] },
  });

  // Tags: create, reuse by name, apply, merge, delete, permissions and isolation.
  const t1 = await ok(
    "POST",
    "tags",
    { name: "Priority", color: "red" },
    "member",
    201,
  );
  const same = await ok("POST", "tags", { name: "priority" }, "member", 201);
  assert.equal(same.id, t1.id);
  const t2 = await ok("POST", "tags", { name: "Partner" }, "owner", 201);
  const applied = await ok(
    "PUT",
    `records/company/${acme.id}/tags`,
    { tagIds: [t1.id, t2.id] },
    "member",
  );
  assert.deepEqual(
    applied.items.map((t) => t.name),
    ["Partner", "Priority"],
  );
  assert.deepEqual(
    (await ok("GET", `companies/${acme.id}`)).tags.map((t) => t.name),
    ["Partner", "Priority"],
  );
  await ok("PUT", `records/deal/${deal.id}/tags`, { tagIds: [t1.id] });
  await refused("PUT", `records/deal/${deal.id}/tags`, {
    tagIds: [crypto.randomUUID()],
  });
  await refused("PATCH", `tags/${t1.id}`, { name: "x" }, "member", 403);
  await refused("PATCH", `tags/${t1.id}`, { name: "Partner" }, "owner", 409);
  await ok(
    "DELETE",
    `tags/${t2.id}?mergeInto=${t1.id}`,
    undefined,
    "owner",
    204,
  );
  assert.deepEqual(
    (await ok("GET", `companies/${acme.id}`)).tags.map((t) => t.name),
    ["Priority"],
  );
  assert.equal((await ok("GET", "tags")).items[0].uses, 2);
  await refused("GET", `/api/workspaces/${W}/tags`, undefined, "other", 404);
  await ok("DELETE", `tags/${t1.id}`, undefined, "owner", 204);
  assert.deepEqual((await ok("GET", `companies/${acme.id}`)).tags, []);

  // Definitions are scoped to their workspace.
  assert.equal(
    (
      await admin.query(
        "select count(*)::int n from public.custom_fields where workspace_id <> $1",
        [W],
      )
    ).rows[0].n,
    0,
  );
  console.log(
    "Custom fields and tags integration passed: admin-only definitions, every field type validated, required and defaults, choices that cannot vanish, archiving keeps values, order and pinned limits, timeline events, tags with merge and delete, and isolation.",
  );
} finally {
  await fx.close();
}
