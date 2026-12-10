import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";

const fx = await startApiFixture("views");
try {
  const { ok, refused, W, users, stage, admin } = fx;
  const query = (entity, body, who) => ok("POST", `query/${entity}`, body, who);
  const names = (result) => result.items.map((i) => i.name ?? i.title);

  // Fields to build a filter from.
  const segment = await ok(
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
    {
      entity: "company",
      label: "Seats",
      type: "number",
      options: { decimals: 0 },
    },
    "owner",
    201,
  );
  await ok(
    "POST",
    "custom-fields",
    { entity: "company", label: "Contract end", type: "date" },
    "owner",
    201,
  );
  await ok(
    "POST",
    "custom-fields",
    { entity: "company", label: "VIP", type: "checkbox" },
    "owner",
    201,
  );
  await ok(
    "POST",
    "custom-fields",
    {
      entity: "company",
      label: "Regions",
      type: "multichoice",
      options: {
        choices: [{ label: "EU" }, { label: "US" }, { label: "Asia" }],
      },
    },
    "owner",
    201,
  );
  const fields = (await ok("GET", "query/company/fields")).items;
  assert.ok(
    fields.some(
      (f) =>
        f.key === "custom.segment" &&
        f.type === "choice" &&
        f.operators.includes("is_any_of"),
    ),
  );
  assert.ok(fields.some((f) => f.key === "name" && !f.custom));

  const day = (offset) =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const mk = (name, custom, extra = {}) =>
    ok(
      "POST",
      "companies",
      {
        name,
        domain: "",
        industry: extra.industry ?? "",
        notes: "",
        archivedAt: null,
        custom,
      },
      "owner",
      201,
    );
  const acme = await mk(
    "Acme",
    {
      segment: "smb",
      seats: 5,
      contract_end: day(10),
      vip: true,
      regions: ["eu"],
    },
    { industry: "Software" },
  );
  const beta = await mk("Beta", {
    segment: "enterprise",
    seats: 500,
    contract_end: day(-3),
    regions: ["eu", "us"],
  });
  const gamma = await mk("Gamma", {
    segment: "enterprise",
    seats: 50,
    regions: ["asia"],
  });
  const delta = await mk("Delta", {});
  const tag = await ok("POST", "tags", { name: "Hot" }, "owner", 201);
  const tag2 = await ok("POST", "tags", { name: "Warm" }, "owner", 201);
  await ok("PUT", `records/company/${beta.id}/tags`, {
    tagIds: [tag.id, tag2.id],
  });
  await ok("PUT", `records/company/${acme.id}/tags`, { tagIds: [tag.id] });

  const leaf = (field, op, value) => ({ field, op, value });
  const q = async (filter, extra = {}) =>
    names(
      await query("company", {
        filter,
        sort: [{ field: "name", dir: "asc" }],
        ...extra,
      }),
    );
  assert.deepEqual(await q(undefined), ["Acme", "Beta", "Delta", "Gamma"]);
  assert.deepEqual(await q(leaf("custom.segment", "is", "enterprise")), [
    "Beta",
    "Gamma",
  ]);
  assert.deepEqual(await q(leaf("custom.segment", "is_empty")), ["Delta"]);
  assert.deepEqual(await q(leaf("custom.seats", "gt", 49)), ["Beta", "Gamma"]);
  assert.deepEqual(await q(leaf("custom.seats", "between", [5, 50])), [
    "Acme",
    "Gamma",
  ]);
  assert.deepEqual(await q(leaf("custom.contract_end", "in_next_days", 30)), [
    "Acme",
  ]);
  assert.deepEqual(
    await q(leaf("custom.contract_end", "before", { days: 0 })),
    ["Beta"],
  );
  assert.deepEqual(await q(leaf("custom.contract_end", "after", day(0))), [
    "Acme",
  ]);
  assert.deepEqual(await q(leaf("custom.vip", "is", true)), ["Acme"]);
  assert.deepEqual(await q(leaf("custom.vip", "is", false)), [
    "Beta",
    "Delta",
    "Gamma",
  ]);
  assert.deepEqual(await q(leaf("custom.regions", "has_any", ["us", "asia"])), [
    "Beta",
    "Gamma",
  ]);
  assert.deepEqual(await q(leaf("custom.regions", "has_all", ["eu", "us"])), [
    "Beta",
  ]);
  assert.deepEqual(await q(leaf("custom.regions", "has_none", ["eu"])), [
    "Delta",
    "Gamma",
  ]);
  assert.deepEqual(await q(leaf("tags", "has_all", [tag.id, tag2.id])), [
    "Beta",
  ]);
  assert.deepEqual(await q(leaf("tags", "has_any", [tag.id])), [
    "Acme",
    "Beta",
  ]);
  assert.deepEqual(await q(leaf("tags", "has_none", [tag.id])), [
    "Delta",
    "Gamma",
  ]);
  assert.deepEqual(await q(leaf("tags", "is_empty")), ["Delta", "Gamma"]);
  assert.deepEqual(await q(leaf("industry", "contains", "soft")), ["Acme"]);
  assert.deepEqual(await q(leaf("name", "starts_with", "ga")), ["Gamma"]);
  assert.deepEqual(await q(leaf("name", "is_not", "acme")), [
    "Beta",
    "Delta",
    "Gamma",
  ]);
  // Groups: (segment is enterprise AND (seats > 100 OR vip)) OR name is Delta
  const nested = {
    op: "or",
    items: [
      {
        op: "and",
        items: [
          leaf("custom.segment", "is", "enterprise"),
          {
            op: "or",
            items: [
              leaf("custom.seats", "gt", 100),
              leaf("custom.vip", "is", true),
            ],
          },
        ],
      },
      leaf("name", "is", "Delta"),
    ],
  };
  assert.deepEqual(await q(nested), ["Beta", "Delta"]);
  assert.deepEqual(await q({ op: "and", items: [] }), [
    "Acme",
    "Beta",
    "Delta",
    "Gamma",
  ]);

  // Sorting, paging and search.
  assert.deepEqual(
    names(
      await query("company", {
        sort: [{ field: "custom.seats", dir: "desc" }],
      }),
    ),
    ["Beta", "Gamma", "Acme", "Delta"],
  );
  const page1 = await query("company", {
    limit: 3,
    sort: [{ field: "name", dir: "asc" }],
  });
  assert.equal(page1.total, 4);
  assert.deepEqual(names(page1), ["Acme", "Beta", "Delta"]);
  const page2 = await query("company", {
    limit: 3,
    after: page1.nextCursor,
    sort: [{ field: "name", dir: "asc" }],
  });
  assert.deepEqual(names(page2), ["Gamma"]);
  assert.equal(page2.nextCursor, null);
  assert.deepEqual(names(await query("company", { q: "amma" })), ["Gamma"]);
  assert.deepEqual(names(await query("company", { q: "%" })), []);
  assert.equal(
    page1.items[0].custom.segment,
    "smb",
    "items carry custom values and tags",
  );
  assert.equal(
    (await query("company", { filter: leaf("name", "is", "Beta") })).items[0]
      .tags.length,
    2,
  );

  // Mistakes are explained, never run.
  for (const [filter, text] of [
    [leaf("custom.nope", "is", "x"), /no field called/],
    [leaf("name", "gt", 3), /cannot be filtered/],
    [leaf("custom.seats", "gt", "many"), /enter a number/],
    [leaf("custom.contract_end", "before", "31/12/2027"), /valid date/],
    [leaf("tags", "has_any", ["x"]), /pick tags/],
    [leaf("custom.vip", "is", "yes"), /yes or no/],
    [
      {
        op: "and",
        items: [
          {
            op: "and",
            items: [
              {
                op: "and",
                items: [
                  {
                    op: "and",
                    items: [{ op: "and", items: [leaf("name", "is", "a")] }],
                  },
                ],
              },
            ],
          },
        ],
      },
      /nested too deeply/,
    ],
  ]) {
    const error = await refused("POST", "query/company", { filter });
    assert.match(error.message, text, JSON.stringify(filter));
  }
  await refused("POST", "query/company", {
    sort: [{ field: "tags", dir: "asc" }],
  });
  await refused("POST", "query/company", {
    filter: { field: "name", op: "is", value: "x", extra: 1 },
  });
  // Injection attempts are just text.
  assert.deepEqual(
    await q(leaf("name", "contains", "'; drop table companies; --")),
    [],
  );
  assert.deepEqual(await q(leaf("custom.segment", "is", "x' or '1'='1")), []);
  assert.equal(
    (await admin.query("select count(*)::int n from public.companies")).rows[0]
      .n,
    4,
  );

  // Deals: next task state, owner "me", money and stage.
  const mkDeal = (title, ownerId, amountMinor, extra = {}) =>
    ok(
      "POST",
      "deals",
      {
        title,
        companyId: null,
        contactId: null,
        ownerId,
        amountMinor,
        notes: "",
        stageId: stage("New"),
        ...extra,
      },
      "owner",
      201,
    );
  const d1 = await mkDeal("Alpha", users.owner, 5000);
  const d2 = await mkDeal("Bravo", users.member, 20000);
  const d3 = await mkDeal("Charlie", users.owner, null);
  await ok(
    "POST",
    "tasks",
    {
      title: "Late",
      assigneeId: users.owner,
      dueOn: day(-2),
      dueTime: null,
      dealId: d1.id,
    },
    "owner",
    201,
  );
  await ok(
    "POST",
    "tasks",
    {
      title: "Soon",
      assigneeId: users.owner,
      dueOn: day(3),
      dueTime: null,
      dealId: d2.id,
    },
    "owner",
    201,
  );
  const dq = async (filter) =>
    names(
      await query("deal", { filter, sort: [{ field: "title", dir: "asc" }] }),
    );
  assert.deepEqual(await dq(leaf("nextTask", "is_any_of", ["overdue"])), [
    "Alpha",
  ]);
  assert.deepEqual(await dq(leaf("nextTask", "is_any_of", ["none"])), [
    "Charlie",
  ]);
  assert.deepEqual(
    await dq(leaf("nextTask", "is_any_of", ["upcoming", "none"])),
    ["Bravo", "Charlie"],
  );
  assert.deepEqual(await dq(leaf("ownerId", "is", "me")), ["Alpha", "Charlie"]);
  assert.deepEqual(await dq(leaf("ownerId", "is", "me")), ["Alpha", "Charlie"]);
  assert.deepEqual(
    await query("deal", { filter: leaf("ownerId", "is", "me") }, "member").then(
      names,
    ),
    ["Bravo"],
  );
  assert.deepEqual(await dq(leaf("amount", "gte", 10000)), ["Bravo"]);
  assert.deepEqual(await dq(leaf("amount", "is_empty")), ["Charlie"]);
  assert.deepEqual(
    await dq({
      op: "and",
      items: [
        leaf("ownerId", "is", users.owner),
        {
          op: "or",
          items: [
            leaf("stageId", "is", stage("Won")),
            leaf("nextTask", "is_any_of", ["overdue"]),
          ],
        },
      ],
    }),
    ["Alpha"],
  );

  // Views: personal, shared, defaults, permissions.
  const config = (filter) => ({
    filter,
    sort: [{ field: "name", dir: "asc" }],
    columns: ["name", "custom.segment"],
  });
  const mine = await ok(
    "POST",
    "views",
    {
      entity: "company",
      name: "Enterprise",
      config: config(leaf("custom.segment", "is", "enterprise")),
    },
    "member",
    201,
  );
  assert.equal(mine.shared, false);
  assert.deepEqual(
    (await ok("GET", "views?entity=company", undefined, "owner")).items,
    [],
  );
  assert.equal(
    (await ok("GET", "views?entity=company", undefined, "member")).items.length,
    1,
  );
  await refused("POST", "views", {
    entity: "company",
    name: "Bad",
    config: config(leaf("custom.missing", "is", "x")),
  });
  await refused("POST", "views", {
    entity: "company",
    name: "Bad",
    config: { ...config(), sort: [{ field: "tags", dir: "asc" }] },
  });
  await refused(
    "POST",
    "views",
    {
      entity: "company",
      name: "Default",
      shared: true,
      isDefault: true,
      config: config(),
    },
    "member",
    403,
  );
  const shared = await ok(
    "POST",
    "views",
    { entity: "company", name: "Everyone", shared: true, config: config() },
    "member",
    201,
  );
  assert.deepEqual(
    (await ok("GET", "views?entity=company", undefined, "owner")).items.map(
      (v) => v.name,
    ),
    ["Everyone"],
  );
  assert.equal(
    (await ok("GET", "views?entity=company", undefined, "owner")).items[0]
      .canEdit,
    true,
  );
  const asOwner = await ok(
    "PATCH",
    `views/${shared.id}`,
    { name: "Everyone v2", isDefault: true, expectedVersion: shared.version },
    "owner",
  );
  assert.equal(asOwner.isDefault, true);
  await refused(
    "PATCH",
    `views/${shared.id}`,
    { name: "x", expectedVersion: shared.version },
    "owner",
    409,
  );
  const second = await ok(
    "POST",
    "views",
    {
      entity: "company",
      name: "Other default",
      shared: true,
      isDefault: true,
      config: config(),
    },
    "owner",
    201,
  );
  assert.equal(
    (await ok("GET", "views?entity=company", undefined, "owner")).items.filter(
      (v) => v.isDefault,
    ).length,
    1,
  );
  assert.equal(
    (await ok("GET", "views?entity=company", undefined, "owner")).items.find(
      (v) => v.isDefault,
    ).id,
    second.id,
  );
  await refused(
    "PATCH",
    `views/${second.id}`,
    { name: "hijack", expectedVersion: second.version },
    "member",
    403,
  );
  await refused("DELETE", `views/${second.id}`, undefined, "member", 403);
  await refused(
    "PATCH",
    `views/${mine.id}`,
    { name: "peek", expectedVersion: 1 },
    "owner",
    404,
  );
  await ok("DELETE", `views/${mine.id}`, undefined, "member", 204);
  await refused("GET", `/api/workspaces/${W}/views`, undefined, "other", 404);

  console.log(
    "Filters, query and views integration passed: every operator on built-in and custom fields, nested groups, relative dates, tags, next-task state, sorting and paging, clear errors, injection safety, and personal, shared and default views with permissions.",
  );
} finally {
  await fx.close();
}
