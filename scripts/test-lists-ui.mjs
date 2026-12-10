import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { startHarness } from "./browser-harness.mjs";

const harness = await startHarness({
  port: Number(process.env.CORECRM_LISTS_UI_PORT ?? 43188),
});
try {
  const { errors, origin, workspaceId } = harness;
  const page = await harness.newPage();
  await harness.signIn(page, "owner@example.test");
  const api = (path, data, method = "post") =>
    page.request[method](`${origin}/api/workspaces/${workspaceId}/${path}`, {
      data,
      headers: { origin },
    });
  const okJson = async (response) => {
    assert.ok(response.ok(), `${response.status()} ${await response.text()}`);
    return response.json();
  };

  // An admin adds fields; one is pinned so it shows as a column straight away.
  await okJson(
    await api("custom-fields", {
      entity: "company",
      label: "Segment",
      type: "choice",
      options: { choices: [{ label: "SMB" }, { label: "Enterprise" }] },
      pinned: true,
    }),
  );
  await okJson(
    await api("custom-fields", {
      entity: "company",
      label: "Seats",
      type: "number",
    }),
  );

  // Fields can also be managed from Settings.
  await page.goto(
    `${origin}/#settings?section=fields&workspace=${workspaceId}`,
  );
  await expect(
    page.getByRole("heading", { name: "Custom fields" }),
  ).toBeVisible();
  await expect(page.getByRole("table").first()).toContainText("Segment");
  await page
    .getByRole("button", { name: "New field", exact: true })
    .first()
    .click();
  let editor = page.getByRole("dialog", { name: "New field" });
  await editor.getByLabel("Name").fill("Renewal date");
  await editor.getByLabel("Type").selectOption("date");
  await editor.getByRole("button", { name: "Add field" }).click();
  await expect(editor).not.toBeVisible();
  await expect(page.getByRole("table").first()).toContainText("Renewal date");
  await page.getByRole("button", { name: "Archive" }).last().click();
  await expect(page.getByRole("table").first()).toContainText("Archived");

  // A default value is set in the field editor and fills new records.
  await page
    .getByRole("button", { name: "New field", exact: true })
    .first()
    .click();
  editor = page.getByRole("dialog", { name: "New field" });
  await editor.getByLabel("Name").fill("Region code");
  await editor.getByLabel("Default value").fill("EU-1");
  await editor.getByRole("button", { name: "Add field" }).click();
  await expect(editor).not.toBeVisible();

  // A company with a custom field and a new tag, made in the editor.
  await page.goto(`${origin}/#companies?workspace=${workspaceId}`);
  await page.getByRole("button", { name: "New company" }).first().click();
  editor = page.getByRole("dialog", { name: "New company" });
  await editor.getByLabel("Company name").fill("Acme");
  await editor.getByLabel("Segment").selectOption({ label: "Enterprise" });
  await editor.getByLabel("Seats").fill("120");
  await editor.getByLabel("New tag").fill("VIP");
  await editor.getByRole("button", { name: "Add tag" }).click();
  await expect(editor.getByLabel("VIP")).toBeChecked();
  await editor.getByRole("button", { name: "Save company" }).click();
  await expect(editor).not.toBeVisible();
  const table = page.getByRole("table");
  await expect(table).toContainText("Acme");
  await expect(table).toContainText("Enterprise");

  // More rows, so there is something to filter.
  for (const name of ["Beta", "Gamma", "Delta"])
    await okJson(
      await api("companies", {
        name,
        domain: "",
        industry: "",
        notes: "",
        archivedAt: null,
        custom: { segment: "smb" },
      }),
    );
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(table).toContainText("Delta");

  // Duplicates are warned about while typing.
  await page.getByRole("button", { name: "New company" }).first().click();
  editor = page.getByRole("dialog", { name: "New company" });
  await editor.getByLabel("Company name").fill("Acme");
  await expect(editor.getByText("This may already exist")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await editor.getByRole("button", { name: "Close editor" }).click();
  await expect(editor).not.toBeVisible();

  // Filter by a custom field, then save it as a view.
  await page.getByRole("button", { name: /^Filters/ }).click();
  const panel = page.getByRole("dialog", { name: "Filters" });
  await panel.getByRole("button", { name: "Add condition" }).click();
  await panel.getByLabel("Field").selectOption({ label: "Segment" });
  await panel.getByLabel("Segment value").selectOption({ label: "Enterprise" });
  await panel.getByRole("button", { name: "Apply filters" }).click();
  await expect(table).toContainText("Acme");
  await expect(table).not.toContainText("Beta");
  await expect(page.getByRole("button", { name: "Filters · 1" })).toBeVisible();
  await page.getByRole("button", { name: "Save as view…" }).click();
  editor = page.getByRole("dialog", { name: "Save view" });
  await editor.getByLabel("Name").fill("Enterprise accounts");
  await editor.getByRole("button", { name: "Save view" }).click();
  await expect(editor).not.toBeVisible();
  await page
    .getByLabel("View", { exact: true })
    .selectOption({ label: "All records" });
  await expect(table).toContainText("Beta");
  await page
    .getByLabel("View", { exact: true })
    .selectOption({ label: "Enterprise accounts" });
  await expect(table).not.toContainText("Beta");
  await expect(table).toContainText("Acme");

  // Back to everything: sorting by a header (the first click reverses the default order) and the column chooser.
  await page
    .getByLabel("View", { exact: true })
    .selectOption({ label: "All records" });
  await page.getByRole("button", { name: "Company", exact: true }).click();
  await expect(table.locator("tbody tr").first()).toContainText("Gamma");
  await page.getByRole("button", { name: /^Columns/ }).click();
  await page.getByLabel("Tags").check();
  await expect(table).toContainText("VIP");

  // Select the page and archive it, with an undo.
  await page.getByLabel("Select all on this page").check();
  await expect(page.getByText("4 selected.")).toBeVisible();
  await page.getByRole("button", { name: /^Change 4 companies/ }).click();
  await page
    .getByRole("dialog", { name: "Change selected records" })
    .getByRole("button", { name: "Archive" })
    .click();
  await expect(page.getByText("No records yet")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(table).toContainText("Acme");

  // A contact with more emails; the same address warns on the next one.
  await page.goto(`${origin}/#contacts?workspace=${workspaceId}`);
  await page.getByRole("button", { name: "New contact" }).first().click();
  editor = page.getByRole("dialog", { name: "New contact" });
  await editor.getByLabel("Contact name").fill("Ann Lee");
  await editor.getByLabel("Email", { exact: true }).fill("ann@acme.test");
  await editor.getByRole("button", { name: "Add email or phone" }).click();
  await editor.getByLabel("Email address").fill("ann@home.test");
  await editor.getByRole("button", { name: "Save contact" }).click();
  await expect(editor).not.toBeVisible();
  await page.getByRole("button", { name: "New contact" }).first().click();
  editor = page.getByRole("dialog", { name: "New contact" });
  await editor.getByLabel("Contact name").fill("Someone else");
  await editor.getByLabel("Email", { exact: true }).fill("ann@home.test");
  await expect(editor.getByText("This may already exist")).toBeVisible();

  // A pinned deal field is filled in the editor and shown on the card.
  page.once("dialog", (dialog) => dialog.accept());
  await editor.getByRole("button", { name: "Close editor" }).click();
  await expect(editor).not.toBeVisible();
  await okJson(
    await api("custom-fields", {
      entity: "deal",
      label: "Priority",
      type: "choice",
      options: { choices: [{ label: "High" }, { label: "Low" }] },
      pinned: true,
    }),
  );
  await page.goto(`${origin}/#pipeline?workspace=${workspaceId}`);
  await page
    .getByRole("button", { name: "New deal", exact: true })
    .first()
    .click();
  editor = page.getByRole("dialog", { name: "New deal" });
  await editor.getByLabel("Deal name").fill("Big renewal");
  await editor.getByLabel("Priority").selectOption({ label: "High" });
  await editor.getByLabel("VIP").check();
  await editor.getByRole("button", { name: "Save deal" }).click();
  await expect(editor).not.toBeVisible();
  await expect(
    page.locator("button.action-card", { hasText: "Big renewal" }),
  ).toContainText("Priority: High");

  // The deals table has filters, selection and bulk changes too.
  await page.getByRole("button", { name: "Table", exact: true }).click();
  const dealRow = page.getByRole("row", { name: /Big renewal/ });
  await expect(dealRow).toBeVisible();
  await dealRow.getByRole("checkbox").check();
  await page.getByRole("button", { name: /^Change 1 deal/ }).click();
  const bulkMenu = page.getByRole("dialog", {
    name: "Change selected records",
  });
  const stageSelect = bulkMenu.getByLabel("Move to stage");
  const stageOptions = await stageSelect.locator("option").allInnerTexts();
  await stageSelect.selectOption({ label: stageOptions[2] });
  await bulkMenu.getByRole("button", { name: "Move deals" }).click();
  await expect(page.getByText(/Changed 1 of 1 deal/)).toBeVisible();
  await page.getByRole("button", { name: /^Filters/ }).click();
  await expect(
    page
      .getByRole("dialog", { name: "Filters" })
      .getByRole("button", { name: "Add condition" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  const stored = await (
    await page.request.get(`${origin}/api/workspaces/${workspaceId}/companies`)
  ).json();
  assert.equal(
    stored.items.find((c) => c.name === "Acme").custom.region_code,
    "EU-1",
    "the default value reached the new record",
  );

  // Admins manage tags in Settings.
  await page.goto(
    `${origin}/#settings?section=fields&workspace=${workspaceId}`,
  );
  await page.getByRole("button", { name: "Edit tag VIP" }).click();
  const tagDialog = page.getByRole("dialog", { name: "Edit VIP" });
  await tagDialog.getByLabel("Name").fill("Key account");
  await tagDialog.getByRole("button", { name: "Save tag" }).click();
  await expect(page.getByRole("table").last()).toContainText("Key account");

  assert.deepEqual(errors, []);
  console.log(
    "Lists browser workflow passed: custom fields in settings and editors, tags, duplicate warnings, filters, saved views, sorting, columns, selection with bulk archive and undo, and extra contact emails.",
  );
} finally {
  await harness.close();
}
