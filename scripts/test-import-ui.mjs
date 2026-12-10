import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { startHarness } from "./browser-harness.mjs";

const harness = await startHarness({ port: 43182 });
try {
  const { admin, errors } = harness;
  const page = await harness.newPage();
  await harness.signIn(page, "owner@example.test");
  await page.getByRole("button", { name: "Account menu" }).click();
  await page
    .getByRole("link", { name: "Import and export", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Import from a spreadsheet" }),
  ).toBeVisible();

  const csv =
    "Full Name;E-mail;Organisation;Mobile\r\n" +
    "Ann Lee;ann@acme.test;Acme;+44 20 7946 0000\r\n" +
    '"Bob, Jr";bob@globex.test;Globex;\r\n' +
    "Ann Again;ANN@acme.test;Acme;\r\n" +
    "Broken;not-an-email;;\r\n";
  const choose = (name, text) =>
    page
      .getByLabel("CSV file")
      .setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(text) });

  // Wrong files are explained, not silently ignored.
  await choose("empty.csv", "Name\r\n");
  await expect(page.getByRole("alert")).toContainText("no data rows");
  await choose("sheet.csv", csv);
  await expect(page.getByRole("status")).toContainText(
    "sheet.csv: 4 rows, 4 columns",
  );
  await page.getByRole("button", { name: "Continue" }).click();

  // Columns are matched automatically and can be changed.
  await expect(page.getByLabel("Column for Name")).toHaveValue("0");
  await expect(page.getByLabel("Column for Email")).toHaveValue("1");
  await expect(page.getByLabel("Column for Company")).toHaveValue("2");
  await expect(page.getByLabel("Column for Phone")).toHaveValue("3");
  await page.getByLabel("Column for Name").selectOption("");
  await expect(page.getByRole("alert")).toContainText(
    "Choose a column for: Name",
  );
  await expect(
    page.getByRole("button", { name: "Check the file" }),
  ).toBeDisabled();
  await page.getByLabel("Column for Name").selectOption("0");
  await page.getByRole("button", { name: "Check the file" }).click();

  // Preview writes nothing and explains each held-back row.
  await expect(page.getByRole("status").first()).toContainText(
    "2 to add, 1 already exist, 1 with problems; 2 new companies will be created",
  );
  const held = page.getByRole("table", {
    name: "Rows that will not be imported",
  });
  await expect(held).toContainText("A contact with this email already exists.");
  await expect(held).toContainText("Email address is not valid.");
  assert.equal(
    (await admin.query("select count(*)::int n from public.contacts")).rows[0]
      .n,
    0,
  );
  const report = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download problem rows" }).click();
  const reportText = await readFile(await (await report).path(), "utf8");
  assert.match(reportText, /Broken;not-an-email|Broken,not-an-email/);
  assert.match(reportText, /Problem/);

  await page.getByRole("button", { name: "Import 2 contacts" }).click();
  await expect(
    page.getByRole("heading", { name: "Import finished" }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toContainText(
    "Added 2 contacts and 2 new companies. 2 rows were left out.",
  );
  const saved = (
    await admin.query(
      `select c.name, c.email, c.phone, co.name as company from public.contacts c
     join public.companies co on co.id = c.company_id order by c.name`,
    )
  ).rows;
  assert.deepEqual(saved, [
    {
      name: "Ann Lee",
      email: "ann@acme.test",
      phone: "+44 20 7946 0000",
      company: "Acme",
    },
    {
      name: "Bob, Jr",
      email: "bob@globex.test",
      phone: null,
      company: "Globex",
    },
  ]);

  // Importing the same file again adds nothing.
  await page.getByRole("button", { name: "Import another file" }).click();
  await choose("sheet.csv", csv);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Check the file" }).click();
  await expect(page.getByRole("status").first()).toContainText(
    "0 to add, 3 already exist, 1 with problems",
  );
  await expect(
    page.getByRole("button", { name: /^Import 0 contacts/ }),
  ).toBeDisabled();

  // Update mode matches on email, reads a custom column and keeps a second email.
  await admin.query(
    `insert into public.custom_fields (workspace_id, entity, key, label, type, options, position)
     select workspace_id, 'contact', 'level', 'Level', 'choice', '{"choices":[{"id":"gold","label":"Gold"}]}', 0
     from public.workspace_members limit 1`,
  );
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Back" }).click();
  await page
    .getByRole("button", { name: "Import another file" })
    .click()
    .catch(() => {});
  await page.reload();
  const update =
    "Name,E-mail,Second email,Level\r\n" +
    "Ann Lee,ann@acme.test,ann@home.test,Gold\r\n" +
    "Nobody,nobody@x.test,,\r\n";
  await choose("update.csv", update);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Column for Second email")).toHaveValue("2");
  await expect(page.getByLabel("Column for Level")).toHaveValue("3");
  await page.getByRole("button", { name: "Check the file" }).click();
  await page.getByText("Update records I already have").click();
  await expect(page.getByRole("status").first()).toContainText(
    "0 to add, 1 to update, 1 not found",
  );
  await page.getByRole("button", { name: "Import: add 0, update 1" }).click();
  await expect(page.getByRole("status")).toContainText("updated 1");
  const ann = (
    await admin.query(
      `select c.custom, (select string_agg(value, ',') from public.contact_methods m where m.contact_id = c.id) as methods
       from public.contacts c where c.email = 'ann@acme.test'`,
    )
  ).rows[0];
  assert.equal(ann.custom.level, "gold");
  assert.equal(ann.methods, "ann@home.test");

  // The imported people show up, and the checklist knows.
  await page.getByRole("link", { name: "Contacts", exact: true }).click();
  await expect(page.getByText("Ann Lee")).toBeVisible();
  await page.getByRole("link", { name: "Pipeline", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Getting started" }),
  ).toContainText("2 of 4 done");

  // Export round trip.
  await page.getByRole("button", { name: "Account menu" }).click();
  await page
    .getByRole("link", { name: "Import and export", exact: true })
    .click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download contacts" }).click();
  const exported = await readFile(await (await download).path(), "utf8");
  assert.ok(exported.includes("Ann Lee,ann@acme.test"));
  assert.ok(exported.includes('"Bob, Jr"'));

  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "Import fits a phone screen",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Import browser workflow passed: file errors, semicolon CSV, auto column match, required-field guard, preview without writes, held-back reasons, problem report, import with company creation, duplicate skip on re-import, checklist update, export and mobile layout.",
  );
} finally {
  await harness.close();
}
