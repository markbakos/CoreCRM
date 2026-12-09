import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { startHarness } from "./browser-harness.mjs";

const harness = await startHarness({
  port: 43180,
  provision: false,
  setupCode: "open-sesame",
});
try {
  const { origin, admin, errors } = harness;
  const page = await harness.newPage();
  await page.goto(origin);
  await expect(
    page.getByRole("heading", { name: "Set up CoreCRM" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toHaveCount(0);

  await page.getByLabel("Setup code").fill("wrong-code");
  await page.getByLabel("Workspace name").fill("Northwind Ltd");
  await page.getByLabel("Your name").fill("Nora Founder");
  await page.getByLabel("Your email").fill("nora@example.test");
  await page.getByLabel(/^Password/).fill("short");
  await page.getByLabel("Confirm password").fill("short");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("alert")).toContainText("at least 12 characters");
  await page.getByLabel(/^Password/).fill("a-long-enough-pass");
  await page.getByLabel("Confirm password").fill("a-long-enough-pass");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "setup code is not correct",
  );
  assert.equal(
    (await admin.query("select count(*)::int n from public.auth_users")).rows[0]
      .n,
    0,
  );

  await page.getByLabel("Setup code").fill("open-sesame");
  await page.getByLabel("Default currency").selectOption("EUR");
  await page.getByRole("radio", { name: /Keep it simple/ }).check();
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(
    page.getByRole("heading", { name: "Pipeline", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Lead", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Account menu" }),
  ).toContainText("Nora Founder");

  // Getting-started checklist: derived from real data, hideable, remembered.
  const panel = page.getByRole("region", { name: "Getting started" });
  await expect(panel).toContainText("0 of 4 done");
  await page.getByRole("button", { name: "New deal", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "New deal", exact: true });
  await editor.getByLabel("Deal name").fill("First deal");
  await editor.getByRole("button", { name: "Save deal", exact: true }).click();
  await expect(panel).toContainText("1 of 4 done");
  await expect(panel.locator("li[data-done=true]")).toHaveCount(1);
  await panel.getByRole("button", { name: "Hide for now" }).click();
  await expect(panel).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Pipeline", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Getting started" }),
  ).toHaveCount(0);

  // After setup the entry point is a plain sign-in, never setup again.
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Sign in to CoreCRM" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Sign in to CoreCRM" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Set up CoreCRM" }),
  ).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  assert.deepEqual(errors, []);
  console.log(
    "Setup browser workflow passed: first-run form, validation, setup code, template/currency, sign-in after setup, never shown again.",
  );
} finally {
  await harness.close();
}
