import { expect, test } from "@playwright/test";

test("switching a deal company away and back preserves its contact", async ({
  page,
}) => {
  await page.goto("/#pipeline");
  await page
    .getByRole("button", { name: /Forma Studio.*Brand strategy partnership/ })
    .click();
  const dialog = page.getByRole("dialog");
  const company = dialog.getByRole("combobox", { name: "Linked company" });
  const contact = dialog.getByRole("combobox", { name: "Linked contact" });
  await company.selectOption({ label: "Layers" });
  await expect(contact.locator("option:checked")).toHaveText("Emma Wilson");
  await expect(
    dialog.getByText(/This contact belongs to a different company/),
  ).toBeVisible();
  await company.selectOption({ label: "Forma Studio" });
  await dialog.getByLabel("Next action").fill("Follow up tomorrow");
  await dialog.getByRole("button", { name: "Save deal" }).click();
  await expect(dialog).not.toBeVisible();
  await page.reload();
  await page
    .getByRole("button", { name: /Forma Studio.*Brand strategy partnership/ })
    .click();
  await expect(contact.locator("option:checked")).toHaveText("Emma Wilson");
  await expect(dialog.getByLabel("Next action")).toHaveValue(
    "Follow up tomorrow",
  );
});

test("an incompatible company cannot be saved without an explicit contact change", async ({
  page,
}) => {
  await page.goto("/#pipeline");
  await page
    .getByRole("button", { name: /Forma Studio.*Brand strategy partnership/ })
    .click();
  const dialog = page.getByRole("dialog");
  const contact = dialog.getByRole("combobox", { name: "Linked contact" });
  await dialog
    .getByRole("combobox", { name: "Linked company" })
    .selectOption({ label: "Layers" });
  await dialog.getByRole("button", { name: "Save deal" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "contact belongs to a different company",
  );
  await expect(contact.locator("option:checked")).toHaveText("Emma Wilson");
  await contact.selectOption({ label: "Unlinked contact name" });
  await dialog.getByRole("button", { name: "Save deal" }).click();
  await expect(dialog).not.toBeVisible();
  await page.reload();
  await page
    .getByRole("button", { name: /Layers.*Brand strategy partnership/ })
    .click();
  await expect(contact).toHaveValue("");
});

test("corrected validation reveals a storage failure inside the company dialog", async ({
  page,
}) => {
  await page.goto("/#companies");
  await page.getByRole("button", { name: "New company", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Company name").fill("Draft company");
  await dialog.getByLabel("Domain").fill("https://invalid/path");
  await dialog.getByRole("button", { name: "Save company" }).click();
  await expect(dialog.getByRole("alert")).toContainText("without https://");
  await dialog.getByLabel("Domain").fill("example.com");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    };
  });
  await dialog.getByRole("button", { name: "Save company" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Browser storage may be full or unavailable",
  );
  await expect(dialog.getByLabel("Company name")).toHaveValue("Draft company");
});
