import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { startHarness } from "./browser-harness.mjs";

const harness = await startHarness({
  port: Number(process.env.CORECRM_PIPELINE_PORT ?? 43176),
});
try {
  const { admin, workspaceId, ownerId, errors } = harness;
  await admin.query("update public.workspaces set default_currency = 'EUR'");
  const teammate = await harness.addMember("sam@example.test", "Sam Seller");
  const page = await harness.newPage();
  await harness.signIn(page, "owner@example.test");
  await expect(
    page.getByRole("heading", { name: "Pipeline", exact: true }),
  ).toBeVisible();
  const column = (name) => page.getByRole("region", { name, exact: true });
  const card = (name, title) =>
    column(name).locator("button.action-card", { hasText: title });
  for (const name of ["New", "Qualified", "Proposal", "Negotiation"])
    await expect(column(name)).toBeVisible();
  await expect(column("Won")).toHaveCount(0);
  const stage = async (title) =>
    (
      await admin.query(
        `select s.name from public.deals d join public.pipeline_stages s on s.id = d.stage_id where d.title = $1`,
        [title],
      )
    ).rows[0]?.name;

  // Create deals in two currencies.
  await page.getByRole("button", { name: "New deal", exact: true }).click();
  let editor = page.getByRole("dialog", { name: "New deal", exact: true });
  await expect(editor.getByLabel("Currency")).toHaveValue("EUR");
  await expect(editor.getByLabel("Deal owner")).toHaveValue(ownerId);
  await editor.getByLabel("Deal name").fill("Euro deal");
  await editor.getByLabel("Deal value").fill("1250.50");
  await editor.getByLabel("Expected close date").fill("2027-03-01");
  await editor.getByRole("button", { name: "Save deal", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(card("New", "Euro deal")).toContainText(/1,250\.50/);
  await page.getByRole("button", { name: "Add deal to Qualified" }).click();
  editor = page.getByRole("dialog", { name: "New deal", exact: true });
  await editor.getByLabel("Deal name").fill("Dollar deal");
  await editor.getByLabel("Deal value").fill("500");
  await editor.getByLabel("Currency").selectOption("USD");
  await editor.getByLabel("Deal owner").selectOption(teammate);
  await editor.getByRole("button", { name: "Save deal", exact: true }).click();
  await expect(card("Qualified", "Dollar deal")).toContainText(/\$500\.00/);
  const summary = page.locator(".pipeline-summary");
  await expect(summary).toContainText(/1,250\.50/);
  await expect(summary).toContainText(/\$500\.00/);
  assert.equal(await stage("Dollar deal"), "Qualified");

  // Invalid money is rejected before saving.
  await page.getByRole("button", { name: "New deal", exact: true }).click();
  editor = page.getByRole("dialog", { name: "New deal", exact: true });
  await editor.getByLabel("Deal name").fill("Bad value");
  await editor.getByLabel("Currency").selectOption("JPY");
  await editor.getByLabel("Deal value").fill("10.5");
  await editor.getByRole("button", { name: "Save deal", exact: true }).click();
  await expect(editor.getByRole("alert")).toContainText("no decimal places");
  page.once("dialog", (dialog) => dialog.accept());
  await editor.getByRole("button", { name: "Close editor" }).click();
  await expect(editor).not.toBeVisible();

  // Move with the accessible menu.
  await page
    .getByRole("button", { name: "Move Euro deal", exact: true })
    .click();
  const menu = page.getByRole("dialog", {
    name: "Move Euro deal",
    exact: true,
  });
  await menu
    .getByLabel("Destination stage")
    .selectOption({ label: "Proposal" });
  await menu.getByRole("button", { name: "Move deal", exact: true }).click();
  await expect(card("Proposal", "Euro deal")).toBeVisible();
  await expect.poll(() => stage("Euro deal")).toBe("Proposal");

  // Move with the keyboard handle (pick up, arrow, drop).
  const handle = page.getByRole("button", {
    name: "Drag Euro deal",
    exact: true,
  });
  await handle.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await expect(card("Negotiation", "Euro deal")).toBeVisible();
  await expect.poll(() => stage("Euro deal")).toBe("Negotiation");

  // A move the server rejects rolls back and tells the user.
  const reject = (route) => route.fulfill({ status: 500, body: "{}" });
  await page.route("**/api/workspaces/*/deals/*/move", reject);
  await page
    .getByRole("button", { name: "Move Dollar deal", exact: true })
    .click();
  const failing = page.getByRole("dialog", {
    name: "Move Dollar deal",
    exact: true,
  });
  await failing.getByLabel("Destination stage").selectOption({ label: "New" });
  await failing.getByRole("button", { name: "Move deal", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Move not saved" }),
  ).toBeVisible();
  await expect(card("Qualified", "Dollar deal")).toBeVisible();
  await page.unroute("**/api/workspaces/*/deals/*/move", reject);
  assert.equal(await stage("Dollar deal"), "Qualified");

  // Editing, conflicts and load-latest.
  await card("Negotiation", "Euro deal").click();
  editor = page.getByRole("dialog", { name: "Euro deal", exact: true });
  await admin.query(
    "update public.deals set expected_close_on = '2027-04-02' where title = 'Euro deal'",
  );
  await editor.getByLabel("Expected close date").fill("2027-05-03");
  await editor.getByRole("button", { name: "Save deal", exact: true }).click();
  await expect(editor.getByRole("alert")).toContainText("changed");
  page.once("dialog", (dialog) => dialog.accept());
  await editor.getByRole("button", { name: "Load latest version" }).click();
  await expect(editor.getByLabel("Expected close date")).toHaveValue(
    "2027-04-02",
  );
  await editor.getByLabel("Deal value").fill("2000");
  await editor.getByLabel("Currency").selectOption("GBP");
  await editor.getByRole("button", { name: "Save deal", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(card("Negotiation", "Euro deal")).toContainText(/£2,000\.00/);
  const saved = (
    await admin.query(
      "select amount_minor::int as a, currency from public.deals where title='Euro deal'",
    )
  ).rows[0];
  assert.deepEqual(saved, { a: 200000, currency: "GBP" });

  // A lost create response must not duplicate the deal on retry.
  let lose = true;
  const lostResponse = async (route) => {
    if (lose && route.request().method() === "POST") {
      lose = false;
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  };
  await page.route("**/api/workspaces/*/deals", lostResponse);
  await page.getByRole("button", { name: "New deal", exact: true }).click();
  editor = page.getByRole("dialog", { name: "New deal", exact: true });
  await editor.getByLabel("Deal name").fill("Retry deal");
  await editor.getByRole("button", { name: "Save deal", exact: true }).click();
  await expect(editor.getByRole("alert")).toContainText("Cannot reach CoreCRM");
  await editor.getByRole("button", { name: "Save deal", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await page.unroute("**/api/workspaces/*/deals", lostResponse);
  assert.equal(
    (
      await admin.query(
        "select count(*)::int as n from public.deals where title='Retry deal'",
      )
    ).rows[0].n,
    1,
  );

  // Search, owner filter, table view, closed stages and archive.
  await page.getByLabel("Search deals").fill("dollar");
  await expect(card("Qualified", "Dollar deal")).toBeVisible();
  await expect(page.locator("button.action-card")).toHaveCount(1);
  await page.getByLabel("Search deals").fill("");
  await page.getByLabel("Filter by owner").selectOption(teammate);
  await expect(page.locator("button.action-card")).toHaveCount(1);
  await page.getByLabel("Filter by owner").selectOption("");
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await expect(
    page.getByRole("row", { name: /Dollar deal.*Qualified/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Board", exact: true }).click();
  await page
    .getByRole("button", { name: "Move Retry deal", exact: true })
    .click();
  const closing = page.getByRole("dialog", {
    name: "Move Retry deal",
    exact: true,
  });
  await expect(closing.getByLabel("Destination stage")).toContainText("Won");
  await closing.getByLabel("Destination stage").selectOption({ label: "Won" });
  await closing.getByRole("button", { name: "Move deal", exact: true }).click();
  await expect(card("Won", "Retry deal")).toHaveCount(0);
  await page.getByRole("button", { name: /^Stages/ }).click();
  await page.getByRole("dialog", { name: "Stages" }).getByLabel("Won").check();
  await expect(card("Won", "Retry deal")).toBeVisible();
  await card("Qualified", "Dollar deal").click();
  editor = page.getByRole("dialog", { name: "Dollar deal", exact: true });
  await editor
    .getByRole("button", { name: "Archive deal", exact: true })
    .click();
  await editor.getByRole("button", { name: "Save deal", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(card("Qualified", "Dollar deal")).toHaveCount(0);
  await page.getByLabel("Include archived").check();
  await expect(card("Qualified", "Dollar deal")).toBeVisible();

  // Persistence and layout.
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Pipeline", exact: true }),
  ).toBeVisible();
  await expect(card("Negotiation", "Euro deal")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert.deepEqual(errors, []);
  console.log(
    "Pipeline browser workflow passed: per-deal currency, per-currency totals, create/edit/archive, menu and keyboard moves, rollback on failed moves, conflicts with load-latest, lost-response retry, search/owner filters, table view, closed stages and mobile layout.",
  );
} finally {
  await harness.close();
}
