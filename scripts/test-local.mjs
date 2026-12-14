import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect as baseExpect } from "@playwright/test";

// The in-browser database starts slower than a network round trip.
const expect = baseExpect.configure({ timeout: 30000 });

// Serves the browser-only build as a plain static site under /crm/, the way any static host would.
const root = fileURLToPath(new URL("../dist-local", import.meta.url));
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".data": "application/octet-stream",
  ".svg": "image/svg+xml",
};
const requests = [];
const server = createServer(async (request, response) => {
  requests.push(request.url);
  const url = new URL(request.url, "http://x");
  if (!url.pathname.startsWith("/crm/")) {
    response.writeHead(404).end();
    return;
  }
  let file = normalize(join(root, url.pathname.slice(5) || "index.html"));
  if (!file.startsWith(root)) return response.writeHead(403).end();
  try {
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
    const data = await readFile(file);
    response.writeHead(200, {
      "content-type": types[extname(file)] ?? "application/octet-stream",
    });
    response.end(data);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(43184, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:43184/crm/";
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ||
    (process.env.CI ? undefined : "/opt/brave-bin/brave"),
  args: ["--no-sandbox"],
});
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
  });
  await context.addInitScript(() =>
    localStorage.setItem("corecrm:landing", "pipeline"),
  );
  const errors = [];
  const open = async () => {
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("dialog", (dialog) => void dialog.accept());
    await page.goto(origin);
    return page;
  };
  const page = await open();

  // First run asks only about the workspace: no accounts, no passwords.
  await expect(
    page.getByRole("heading", { name: "Set up CoreCRM" }),
  ).toBeVisible();
  await expect(page.getByLabel(/^Password/)).toHaveCount(0);
  await expect(page.getByLabel("Your email")).toHaveCount(0);
  await expect(page.getByLabel("Setup code")).toHaveCount(0);
  await expect(
    page.getByText("saved in this browser on this device only"),
  ).toBeVisible();
  await page.getByLabel("Workspace name").fill("Solo Studio");
  await page.getByLabel("Your name").fill("Sam Solo");
  await page.getByLabel("Default currency").selectOption("GBP");
  await page.getByRole("radio", { name: /Keep it simple/ }).check();
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(
    page.getByRole("heading", { name: "Pipeline", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Lead", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  await expect(page.getByText("Saved in this browser only.")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Getting started" }),
  ).toContainText("0 of 3 done");

  // The same screens and rules as the server: create, version, persist across reloads.
  await page.getByRole("button", { name: "New deal", exact: true }).click();
  let editor = page.getByRole("dialog", { name: "New deal", exact: true });
  await expect(editor.getByLabel("Currency")).toHaveValue("GBP");
  await editor.getByLabel("Deal name").fill("First local deal");
  await editor.getByLabel("Deal value").fill("1200");
  await editor.getByRole("button", { name: "Save deal", exact: true }).click();
  const card = page
    .getByRole("region", { name: "Lead", exact: true })
    .locator("button.action-card", { hasText: "First local deal" });
  await expect(card).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Getting started" }),
  ).toContainText("1 of 3 done");
  await page.reload();
  await expect(
    page
      .getByRole("region", { name: "Lead", exact: true })
      .locator("button.action-card", { hasText: "First local deal" }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Lead", exact: true }),
  ).toContainText("£1,200");

  // No team features without accounts.
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(
    page
      .getByRole("navigation", { name: "Settings sections" })
      .getByRole("link"),
  ).toHaveText(["General", "Pipelines", "Fields and tags"]);

  // Import a spreadsheet, then export it again.
  await page.getByRole("button", { name: "Account menu" }).click();
  await page
    .getByRole("dialog", { name: "Account menu" })
    .getByRole("link", { name: "Import and export" })
    .click();
  await page.getByLabel("CSV file").setInputFiles({
    name: "people.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Name,Email,Company\nAnn Lee,ann@acme.test,Acme\nBob Ray,bob@globex.test,Globex\n",
    ),
  });
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Check the file" }).click();
  await expect(page.getByRole("status").first()).toContainText("2 to add");
  await page.getByRole("button", { name: "Import 2 contacts" }).click();
  await expect(
    page.getByRole("heading", { name: "Import finished" }),
  ).toBeVisible();
  const contactsDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download contacts" }).click();
  const exported = await readFile(
    await (await contactsDownload).path(),
    "utf8",
  );
  assert.ok(exported.includes("Ann Lee,ann@acme.test"));

  // A full backup can be downloaded, the data erased, and the backup restored.
  const backupEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download a full backup" }).click();
  const backupPath = await (await backupEvent).path();
  assert.ok(
    (await stat(backupPath)).size > 100_000,
    "backup holds the database",
  );
  await page.getByRole("button", { name: "Erase everything" }).click();
  await expect(
    page.getByRole("heading", { name: "Set up CoreCRM" }),
  ).toBeVisible();
  // After erasing there is no workspace; a throwaway one lets us reach the restore control.
  await page.getByLabel("Workspace name").fill("Temp");
  await page.getByLabel("Your name").fill("Temp");
  await page.getByRole("button", { name: "Create workspace" }).click();
  // The address still points at Import and export, so the page opens there.
  await expect(
    page.getByRole("heading", { name: "Import and export", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Restore from a backup").setInputFiles(backupPath);
  // The page reloads on the same screen, now showing the restored workspace.
  await expect(page.locator(".sidebar select, .sidebar")).toContainText(
    "Solo Studio",
    { timeout: 60000 },
  );
  await page.getByRole("link", { name: "Pipeline", exact: true }).click();
  await expect(
    page.locator("button.action-card", { hasText: "First local deal" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Contacts", exact: true }).click();
  await expect(page.getByText("Ann Lee")).toBeVisible();

  // Tasks, notes, the timeline and search run on the same server code in the browser.
  await page.getByRole("link", { name: "My day", exact: true }).click();
  await page
    .getByRole("button", { name: "New task", exact: true })
    .first()
    .click();
  const taskEditor = page.getByRole("dialog", {
    name: "New task",
    exact: true,
  });
  await taskEditor.getByLabel("What needs to be done").fill("Call the studio");
  await taskEditor.getByRole("button", { name: "Today", exact: true }).click();
  // Due at midnight with a reminder at that time, so it has already come up.
  await taskEditor.getByLabel("Time (optional)").fill("00:00");
  await taskEditor.getByLabel("Remind the assignee").selectOption("0");
  await taskEditor
    .getByRole("button", { name: "Save task", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Overdue", exact: true }),
  ).toContainText("Call the studio");
  // There is no background worker in this edition, so the reminder shows in the tab, once.
  await expect(page.getByText("Task due: Call the studio")).toBeVisible();
  await page.getByRole("button", { name: "Snooze 1 hour" }).click();
  await expect(page.getByText("Task due: Call the studio")).not.toBeVisible();
  await page.getByRole("link", { name: "Pipeline", exact: true }).click();
  await page
    .locator("button.action-card", { hasText: "First local deal" })
    .click();
  const dealEditor = page.getByRole("dialog", { name: "First local deal" });
  await dealEditor.getByRole("tab", { name: "Activity" }).click();
  await dealEditor.getByLabel("Add to the timeline").fill("Met at the fair");
  await dealEditor
    .getByRole("button", { name: "Add note", exact: true })
    .click();
  await expect(
    dealEditor.getByRole("list", { name: "Timeline" }),
  ).toContainText("Met at the fair");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Search CoreCRM" });
  await palette.getByRole("combobox").fill("fair");
  await expect(
    palette.getByRole("option", { name: /Met at the fair/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // The 1.2 features run on the same routes in the browser database.
  await page.evaluate(() => {
    location.hash = "settings?section=fields";
  });
  const addField = async (name, type, choices = []) => {
    await page
      .getByRole("button", { name: "New field", exact: true })
      .first()
      .click();
    const dialog = page.getByRole("dialog", { name: "New field" });
    await dialog.getByLabel("Name").fill(name);
    await dialog.getByLabel("Type").selectOption(type);
    for (const [index, choice] of choices.entries()) {
      if (index > 0)
        await dialog.getByRole("button", { name: "Add choice" }).click();
      await dialog.getByLabel(`Choice ${index + 1}`).fill(choice);
    }
    await dialog.getByRole("button", { name: "Add field" }).click();
    await expect(dialog).not.toBeVisible();
  };
  await page.getByLabel("Fields of").selectOption("company");
  await addField("Seats", "number");
  await addField("Regions", "multichoice", ["EU", "US"]);
  await page.getByRole("link", { name: "Companies", exact: true }).click();
  const newCompany = async (name, domain, seats, region) => {
    await page.getByRole("button", { name: "New company" }).first().click();
    const dialog = page.getByRole("dialog", { name: "New company" });
    await dialog.getByLabel("Company name").fill(name);
    await dialog.getByLabel("Domain").fill(domain);
    await dialog.getByLabel("Seats").fill(seats);
    await dialog.getByLabel(region, { exact: true }).check();
    return dialog;
  };
  let company = await newCompany("Acme", "acme.test", "10", "EU");
  await company.getByRole("button", { name: "Save company" }).click();
  await expect(company).not.toBeVisible();
  company = await newCompany("Acme Ltd", "acme.test", "2", "US");
  await expect(company.getByText("This may already exist")).toBeVisible();
  await company.getByRole("button", { name: "Save company" }).click();
  await expect(company).not.toBeVisible();

  // A filter on a multiple-choice field and a number, then a search by part of a name.
  await page.getByRole("button", { name: /^Filters/ }).click();
  const panel = page.getByRole("dialog", { name: "Filters" });
  await panel.getByRole("button", { name: "Add condition" }).click();
  await panel.getByLabel("Field").selectOption({ label: "Regions" });
  await panel
    .getByRole("group", { name: "Regions value" })
    .getByLabel("EU")
    .check();
  await panel.getByRole("button", { name: "Apply filters" }).click();
  const rows = page.getByRole("table").locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Acme");
  await page.getByRole("button", { name: /^Filters/ }).click();
  await panel.getByRole("button", { name: "Clear filters" }).click();
  await page.getByLabel("Search companies").fill("cme l");
  await expect(rows).toHaveCount(1);
  await page.getByLabel("Search companies").fill("");

  // Duplicates are found and merged, and the merge can be undone.
  await page.getByRole("link", { name: "Duplicates", exact: true }).click();
  await page
    .getByRole("region", { name: "Same website" })
    .getByRole("button", { name: /^Merge .* into / })
    .first()
    .click();
  await page.getByRole("button", { name: /^Merge into / }).click();
  await expect(
    page.getByRole("heading", { name: "Recent merges" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Undo merge" }).first().click();
  await expect(page.getByText("Merge undone.")).toBeVisible();

  // A whole-workspace file can be saved for moving to a server.
  await page.evaluate(() => {
    location.hash = "data";
  });
  const workspaceFile = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download workspace file" }).click();
  const saved = JSON.parse(
    await readFile(await (await workspaceFile).path(), "utf8"),
  );
  assert.equal(saved.format, "corecrm-workspace");
  assert.ok(saved.tables.companies.length >= 2);

  // Only one tab may use the data at a time.
  const second = await context.newPage();
  await second.goto(origin);
  await expect(second.getByRole("alert")).toContainText(
    "already open in another tab",
  );
  await second.close();

  // Nothing about the app's data ever went to a server.
  assert.deepEqual(
    requests.filter((url) => url.includes("/api/")),
    [],
  );
  assert.deepEqual(errors, []);
  console.log(
    "Browser-only mode passed: static hosting under a subpath, account-free setup, deals persisted across reloads, import/export, custom fields, filters, search, duplicate merge with undo and the workspace file, backup/erase/restore, no team features, single-tab lock, no API traffic.",
  );
} finally {
  await browser.close();
  server.close();
}
