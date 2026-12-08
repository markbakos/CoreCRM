import { expect, test } from "@playwright/test";

test("a failed save error clears when another company editor opens", async ({
  page,
}) => {
  await page.goto("/#companies");
  await page.getByRole("button", { name: "New company", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Company name").fill("Draft company");
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      Storage.prototype.setItem = setItem;
      if (key === "corecrm-evaluation-v1")
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      setItem.call(this, key, value);
    };
  });
  await dialog.getByRole("button", { name: "Save company" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Browser storage may be full or unavailable",
  );

  page.once("dialog", (confirm) => confirm.accept());
  await dialog.getByRole("button", { name: "Close editor" }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole("button", { name: "Forma Studio", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("clearing editor errors keeps a corrupt-storage load error and blocks saves", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("corecrm-evaluation-v1", "{");
  });
  await page.goto("/#companies");
  const loadError = page.getByRole("alert");
  await expect(loadError).toContainText("Saved workspace could not be read");
  await page.getByRole("button", { name: "New company", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Company name").fill("Unwritable company");
  await dialog.getByRole("button", { name: "Save company" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Saved workspace could not be read",
  );
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem("corecrm-evaluation-v1")),
    )
    .toBe("{");

  page.once("dialog", (confirm) => confirm.accept());
  await dialog.getByRole("button", { name: "Close editor" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(loadError).toContainText("Saved workspace could not be read");
  await page.reload();
  await expect(page.getByRole("alert")).toContainText(
    "Saved workspace could not be read",
  );
});
