import { test, expect } from "@playwright/test";
test("create, edit, filter, persist and inspect a deal", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Sales pipeline" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "New deal", exact: true }).click();
  await page
    .getByLabel("Deal name", { exact: true })
    .fill("Research partnership");
  await page.getByLabel("Company", { exact: true }).fill("Example Company");
  await page.getByLabel("Deal value").fill("12000");
  await page
    .getByRole("combobox", { name: "Stage", exact: true })
    .selectOption("Proposal");
  await page
    .getByLabel("Next action", { exact: true })
    .fill("Review discovery brief");
  await page.getByRole("button", { name: "Save deal" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page
    .getByRole("searchbox", { name: "Search deals" })
    .fill("Research partnership");
  await expect(
    page.getByRole("button", { name: /Example Company.*Research partnership/ }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByText("Research partnership", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: /Example Company.*Research partnership/ })
    .click();
  await page
    .getByRole("combobox", { name: "Stage", exact: true })
    .selectOption("Won");
  await page.getByRole("button", { name: "Save deal" }).click();
  await expect(
    page.getByText("Research partnership", { exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Include won & lost").check();
  await expect(
    page.getByText("Research partnership", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await expect(
    page.getByRole("cell", { name: "Example Company", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Insights" }).click();
  await expect(
    page.getByRole("heading", { name: "Pipeline insights" }),
  ).toBeVisible();
  await expect(page.locator(".chart svg")).toBeVisible();
});
test("mobile navigation and keyboard dismissal keep focus usable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "New deal", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page
    .getByRole("searchbox", { name: "Search deals" })
    .fill("does-not-exist");
  await expect(
    page.getByRole("heading", { name: "No deals found" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(
    page.getByRole("heading", { name: "No deals found" }),
  ).toHaveCount(0);
});
