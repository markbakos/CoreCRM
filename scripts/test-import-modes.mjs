import assert from "node:assert/strict";
import { startApiFixture } from "./api-fixture.mjs";

const fx = await startApiFixture("impmodes");
try {
  const { ok, refused, admin, users } = fx;
  const imp = (kind, rows, extra = {}) =>
    ok("POST", `imports/${kind}`, {
      rows,
      dryRun: false,
      duplicates: "skip",
      ...extra,
    });
  const company = (name, extra = {}) => ({
    name,
    domain: "",
    industry: "",
    notes: "",
    custom: {},
    ...extra,
  });
  const contact = (name, extra = {}) => ({
    name,
    email: "",
    phone: "",
    jobTitle: "",
    notes: "",
    companyName: "",
    emails: [],
    phones: [],
    custom: {},
    ...extra,
  });

  await ok(
    "POST",
    "custom-fields",
    {
      entity: "company",
      label: "Segment",
      type: "choice",
      options: { choices: [{ label: "SMB" }, { label: "Enterprise" }] },
      required: true,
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
    { entity: "company", label: "Renewal", type: "date" },
    "owner",
    201,
  );
  await ok(
    "POST",
    "custom-fields",
    { entity: "company", label: "Key account", type: "checkbox" },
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
      options: { choices: [{ label: "EU" }, { label: "US" }] },
    },
    "owner",
    201,
  );
  await ok(
    "POST",
    "custom-fields",
    {
      entity: "company",
      label: "Contract value",
      type: "money",
      options: { currency: "EUR" },
    },
    "owner",
    201,
  );
  await ok(
    "POST",
    "custom-fields",
    { entity: "company", label: "Account manager", type: "user" },
    "owner",
    201,
  );

  // Custom cells become typed values; mistakes name the row and the field.
  const rows = [
    company("Acme", {
      domain: "https://www.acme.test/about",
      custom: {
        Segment: "enterprise",
        seats: "1,200",
        renewal: "2027-05-01",
        key_account: "yes",
        Regions: "EU; US",
        contract_value: "12,500.50",
        account_manager: "a@example.test",
      },
    }),
    company("Beta", { custom: { segment: "SMB" } }),
    company("No segment"),
    company("Bad seats", { custom: { segment: "smb", seats: "lots" } }),
    company("Bad choice", { custom: { segment: "gigantic" } }),
    company("Bad column", { custom: { segment: "smb", nonsense: "x" } }),
    company("Bad date", { custom: { segment: "smb", renewal: "01/05/2027" } }),
    company("Bad person", {
      custom: { segment: "smb", account_manager: "nobody@x.test" },
    }),
  ];
  const dry = await imp("companies", rows, { dryRun: true });
  assert.deepEqual([dry.create, dry.invalid, dry.created], [2, 6, 0]);
  assert.equal(
    (await admin.query("select count(*)::int n from public.companies")).rows[0]
      .n,
    0,
    "a dry run writes nothing",
  );
  const done = await imp("companies", rows);
  assert.deepEqual([done.created, done.invalid], [2, 6]);
  const reasons = Object.fromEntries(
    done.rows
      .filter((r) => r.status === "invalid")
      .map((r) => [rows[r.index].name, r.reason]),
  );
  assert.match(reasons["No segment"], /Segment is required/);
  assert.match(reasons["Bad seats"], /Seats: enter a number/);
  assert.match(reasons["Bad choice"], /not one of the choices/);
  assert.match(reasons["Bad column"], /no custom field "nonsense"/);
  assert.match(reasons["Bad date"], /YYYY-MM-DD/);
  assert.match(reasons["Bad person"], /not a member/);
  const acme = (await ok("POST", "query/company", { q: "acme" })).items[0];
  assert.equal(acme.domain, "acme.test");
  assert.deepEqual(acme.custom, {
    segment: "enterprise",
    seats: 1200,
    renewal: "2027-05-01",
    key_account: true,
    regions: ["eu", "us"],
    contract_value: { amountMinor: 1250050, currency: "EUR" },
    account_manager: users.owner,
  });

  // Update and upsert match on website, then name; blank cells never erase.
  const upd = await imp(
    "companies",
    [
      company("Acme Corporation", {
        domain: "acme.test",
        industry: "Software",
        custom: { seats: "1300" },
      }),
      company("Beta", { notes: "Renewal talks", custom: { segment: "" } }),
      company("Ghost", { custom: { segment: "smb" } }),
    ],
    { mode: "update" },
  );
  assert.deepEqual(
    [upd.update, upd.missing, upd.create, upd.updated, upd.created],
    [2, 1, 0, 2, 0],
  );
  const acme2 = (await ok("POST", "query/company", { q: "acme" })).items[0];
  assert.equal(acme2.name, "Acme Corporation");
  assert.equal(acme2.industry, "Software");
  assert.equal(acme2.custom.seats, 1300);
  assert.equal(
    acme2.custom.segment,
    "enterprise",
    "unmentioned fields keep their values",
  );
  const beta = (await ok("POST", "query/company", { q: "beta" })).items[0];
  assert.equal(beta.custom.segment, "smb", "an empty cell does not erase");
  assert.equal(beta.notes, "Renewal talks");
  const ups = await imp(
    "companies",
    [
      company("Gamma", { custom: { segment: "smb" } }),
      company("Gamma", { custom: { segment: "enterprise" } }),
      company("Beta", { industry: "Retail" }),
    ],
    { mode: "upsert" },
  );
  assert.deepEqual([ups.create, ups.update, ups.duplicate], [1, 1, 1]);
  assert.match(
    ups.rows.find((r) => r.status === "duplicate").reason,
    /earlier in the file/,
  );
  assert.equal((await ok("POST", "query/company", { limit: 1 })).total, 3);
  const skipDup = await imp("companies", [
    company("beta", { custom: { segment: "smb" } }),
  ]);
  assert.equal(skipDup.duplicate, 1, "plain imports still skip duplicates");

  // Contacts: several emails and phones, matching on any of them.
  const people = await imp("contacts", [
    contact("Ann Lee", {
      email: "ann@acme.test",
      emails: ["ann.lee@home.test", "ANN@acme.test"],
      phones: ["+1 555 010 2000"],
      companyName: "Acme Corporation",
    }),
    contact("Bob Ray", {
      email: "bob@acme.test",
      emails: ["bob@home.test"],
      phones: ["555 010 3000"],
      phone: "555 010 4000",
    }),
    contact("Dee", { emails: ["bad address"] }),
    contact("Cy", { emails: ["cy@x.test", "cy@x.test"] }),
  ]);
  assert.deepEqual([people.created, people.invalid], [3, 1]);
  assert.match(
    people.rows.find((r) => r.status === "invalid").reason,
    /bad address/,
  );
  const bob = (await ok("POST", "query/contact", { q: "bob" })).items[0];
  assert.deepEqual(
    bob.methods.map((m) => m.value),
    ["bob@home.test", "555 010 3000"],
  );
  const ann = (await ok("POST", "query/contact", { q: "ann" })).items[0];
  assert.equal(ann.companyName, "Acme Corporation");
  const ann2 = await imp(
    "contacts",
    [
      contact("Ann Lee", {
        email: "ann@acme.test",
        emails: ["ann@new.test"],
        jobTitle: "CTO",
        phone: "555 999 0000",
      }),
      contact("Ann via home", { emails: ["ann.lee@home.test"], custom: {} }),
      contact("Zed", { email: "zed@x.test" }),
    ],
    { mode: "update" },
  );
  assert.deepEqual([ann2.update, ann2.missing], [2, 1]);
  const annNow = await ok("GET", `contacts/${ann.id}`);
  assert.equal(annNow.jobTitle, "CTO");
  assert.equal(annNow.phone, "555 999 0000");
  assert.ok(
    annNow.methods.some((m) => m.value === "ann@new.test"),
    "an unseen email is kept as a further one",
  );
  assert.equal(
    annNow.name,
    "Ann via home",
    "the last matching row wins for plain fields",
  );
  const created = await imp(
    "contacts",
    [contact("Zed", { email: "zed@x.test" })],
    { mode: "upsert" },
  );
  assert.equal(created.created, 1);

  // Large files in one request.
  const big = Array.from({ length: 10_000 }, (_, i) =>
    company(`Bulk ${i}`, {
      domain: `bulk${i}.test`,
      custom: { segment: "smb" },
    }),
  );
  const start = performance.now();
  const bigResult = await imp("companies", big);
  const seconds = (performance.now() - start) / 1000;
  assert.equal(bigResult.created, 10_000);
  assert.ok(seconds < 30, `10,000 rows took ${seconds.toFixed(1)} s`);
  await refused("POST", "imports/companies", {
    rows: Array(10_001).fill(company("x")),
    dryRun: true,
    duplicates: "skip",
  });
  console.log(
    `Import modes integration passed: typed custom cells with row-level reasons, dry runs, update and upsert on website, name and any email, empty cells keep values, further emails and phones, and 10,000 rows in ${seconds.toFixed(1)} s.`,
  );
} finally {
  await fx.close();
}
