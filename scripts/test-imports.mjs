import assert from "node:assert/strict";
import { startHarness } from "./browser-harness.mjs";

const harness = await startHarness({ port: 43181 });
try {
  const { origin, admin, workspaceId, password } = harness;
  const signIn = await fetch(`${origin}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ email: "owner@example.test", password }),
  });
  assert.equal(signIn.status, 200);
  const cookie = signIn.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const call = (path, body) =>
    fetch(`${origin}/api/workspaces/${workspaceId}${path}`, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", origin, cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
  const count = async (table) =>
    (await admin.query(`select count(*)::int n from public.${table}`)).rows[0]
      .n;

  const company = (name, domain = "", industry = "", notes = "") => ({
    name,
    domain,
    industry,
    notes,
  });
  const companies = [
    company("Acme", "https://www.Acme.com/about", "Tools"),
    company("Globex", "globex.io"),
    company("  "),
    company("Bad site", "not a domain"),
    company("acme"),
    company("Initech", "acme.com"),
    company("Umbrella"),
  ];
  // Preview creates nothing and explains every row.
  let preview = await (
    await call("/imports/companies", {
      rows: companies,
      dryRun: true,
      duplicates: "skip",
    })
  ).json();
  assert.equal(await count("companies"), 0);
  assert.deepEqual(
    preview.rows.map((r) => r.status),
    [
      "create",
      "create",
      "invalid",
      "invalid",
      "duplicate",
      "duplicate",
      "create",
    ],
  );
  assert.equal(preview.create, 3);
  assert.equal(preview.created, 0);

  let result = await (
    await call("/imports/companies", {
      rows: companies,
      dryRun: false,
      duplicates: "skip",
    })
  ).json();
  assert.equal(result.created, 3);
  assert.equal(await count("companies"), 3);
  assert.equal(
    (
      await admin.query(
        "select domain from public.companies where name = 'Acme'",
      )
    ).rows[0].domain,
    "acme.com",
  );

  // Running the same file again skips what exists; "import anyway" keeps them.
  result = await (
    await call("/imports/companies", {
      rows: companies,
      dryRun: false,
      duplicates: "skip",
    })
  ).json();
  assert.equal(result.created, 0);
  assert.equal(await count("companies"), 3);
  result = await (
    await call("/imports/companies", {
      rows: [company("Globex")],
      dryRun: false,
      duplicates: "import",
    })
  ).json();
  assert.equal(result.created, 1);

  const contact = (name, email = "", companyName = "") => ({
    name,
    email,
    phone: "",
    jobTitle: "",
    notes: "",
    companyName,
  });
  const contacts = [
    contact("Ann", "ann@acme.com", "Acme"),
    contact("Bob", "BOB@globex.io", "globex"),
    contact("Cy", "ann@ACME.com"),
    contact("Dee", "bad-email"),
    contact("Eve", "", "Brand New Co"),
    contact("Fay", "fay@x.test", "Brand New Co"),
  ];
  preview = await (
    await call("/imports/contacts", {
      rows: contacts,
      dryRun: true,
      duplicates: "skip",
    })
  ).json();
  assert.deepEqual(
    preview.rows.map((r) => r.status),
    ["create", "create", "duplicate", "invalid", "create", "create"],
  );
  assert.equal(preview.companiesToCreate, 1);
  assert.equal(await count("contacts"), 0);
  result = await (
    await call("/imports/contacts", {
      rows: contacts,
      dryRun: false,
      duplicates: "skip",
    })
  ).json();
  assert.equal(result.created, 4);
  assert.equal(result.companiesCreated, 1);
  const linked = (
    await admin.query(
      `select c.name, co.name as company from public.contacts c left join public.companies co on co.id = c.company_id order by c.name`,
    )
  ).rows;
  assert.deepEqual(linked, [
    { name: "Ann", company: "Acme" },
    { name: "Bob", company: "Globex" },
    { name: "Eve", company: "Brand New Co" },
    { name: "Fay", company: "Brand New Co" },
  ]);
  assert.equal(
    (
      await admin.query(
        "select count(*)::int n from public.companies where name = 'Brand New Co'",
      )
    ).rows[0].n,
    1,
    "one new company for two contacts",
  );
  assert.equal(
    (
      await admin.query(
        "select count(*)::int n from public.contacts where email is null",
      )
    ).rows[0].n,
    1,
    "blank email stored as null",
  );

  // Limits and shape.
  assert.equal(
    (
      await call("/imports/contacts", {
        rows: [],
        dryRun: true,
        duplicates: "skip",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call("/imports/contacts", {
        rows: Array(10001).fill(contact("X")),
        dryRun: true,
        duplicates: "skip",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call("/imports/companies", {
        rows: [{ name: "x" }],
        dryRun: true,
        duplicates: "skip",
      })
    ).status,
    400,
  );

  // Exports are CSV with formula protection and nothing from other workspaces.
  await admin.query(
    "insert into public.companies (workspace_id, name, notes) values ($1, '=HYPERLINK(\"x\")', 'line one\nline, two')",
    [workspaceId],
  );
  const exported = await call("/exports/companies");
  assert.equal(exported.status, 200);
  assert.match(exported.headers.get("content-type"), /text\/csv/);
  assert.match(exported.headers.get("content-disposition"), /attachment/);
  const bytes = new Uint8Array(await exported.arrayBuffer());
  assert.deepEqual(
    [...bytes.slice(0, 3)],
    [0xef, 0xbb, 0xbf],
    "BOM so spreadsheets read UTF-8",
  );
  const csv = new TextDecoder("utf-8", { ignoreBOM: true })
    .decode(bytes)
    .slice(1);
  assert.ok(csv.startsWith("Name,Website,Industry,Notes,Archived,Tags\r\n"));
  assert.ok(
    csv.includes(`"'=HYPERLINK(""x"")"`),
    "formula cells are neutralised",
  );
  assert.ok(csv.includes(`"line one\nline, two"`));
  assert.equal((await call("/exports/people")).status, 404);
  const anonymous = await fetch(
    `${origin}/api/workspaces/${workspaceId}/exports/contacts`,
  );
  assert.equal(anonymous.status, 401);
  console.log(
    "Import/export API integration passed: preview without writes, per-row invalid/duplicate reasons, domain normalisation, company linking and creation, skip vs import duplicates, limits, CSV export with formula protection, auth.",
  );
} finally {
  await harness.close();
}
