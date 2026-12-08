import { expect, test } from "@playwright/test";
test("company/contact creation, linked deal, rename, archive and restore persist", async ({
  page,
}) => {
  await page.goto("/#companies");
  await page.getByRole("button", { name: "New company", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Company name", exact: true })
    .fill("Example Labs");
  await page.getByRole("textbox", { name: /^Domain/ }).fill("example.test");
  await page.getByRole("button", { name: "Save company", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("link", { name: "Contacts", exact: true }).click();
  await page.getByRole("button", { name: "New contact", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Contact name", exact: true })
    .fill("Ada Example");
  await page
    .getByRole("textbox", { name: "Email", exact: true })
    .fill("ada@example.test");
  await page
    .getByRole("combobox", { name: "Contact company", exact: true })
    .selectOption({ label: "Example Labs" });
  await page.getByRole("button", { name: "Save contact", exact: true }).click();
  await page.getByRole("link", { name: /Pipeline/ }).click();
  await page.getByRole("button", { name: "New deal", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Deal name", exact: true })
    .fill("Linked partnership");
  await page
    .getByRole("combobox", { name: "Linked contact", exact: true })
    .selectOption({ label: "Ada Example" });
  await expect(
    page
      .getByRole("combobox", { name: "Linked company", exact: true })
      .locator("option:checked"),
  ).toHaveText("Example Labs");
  await page.getByRole("button", { name: "Save deal", exact: true }).click();
  await page.getByRole("link", { name: "Companies", exact: true }).click();
  await page.getByRole("button", { name: "Example Labs", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Company name", exact: true })
    .fill("Renamed Labs");
  await page.getByRole("button", { name: "Save company", exact: true }).click();
  await page.reload();
  await page.getByRole("link", { name: /Pipeline/ }).click();
  await expect(
    page.getByRole("button", { name: /Renamed Labs.*Linked partnership/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Contacts", exact: true }).click();
  await page.getByRole("button", { name: "Ada Example", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Linked partnership", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Archive contact", exact: true })
    .click();
  await page.getByRole("button", { name: "Save contact", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Ada Example", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Include archived").check();
  await page.getByRole("button", { name: "Ada Example", exact: true }).click();
  await page
    .getByRole("button", { name: "Restore contact", exact: true })
    .click();
  await page.getByRole("button", { name: "Save contact", exact: true }).click();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Ada Example", exact: true }),
  ).toBeVisible();
});
test("invalid company domain and cancelled dirty editor preserve data", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#companies");
  await page.getByRole("button", { name: "New company", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Company name", exact: true })
    .fill("Draft company");
  await page
    .getByRole("textbox", { name: /^Domain/ })
    .fill("https://invalid/path");
  await page.getByRole("button", { name: "Save company", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("without https://");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("textbox", { name: "Company name", exact: true }),
  ).toHaveValue("Draft company");
  page.once("dialog", (dialog) => dialog.accept());
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(page.getByRole("button", { name: /Draft company/ })).toHaveCount(
    0,
  );
});

test("browser back cannot silently discard a dirty record", async ({
  page,
}) => {
  await page.goto("/#pipeline");
  await page.getByRole("link", { name: "Companies", exact: true }).click();
  await page.getByRole("button", { name: "New company", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Company name", exact: true })
    .fill("Unsaved company");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.goBack();
  await expect(
    page.getByRole("textbox", { name: "Company name", exact: true }),
  ).toHaveValue("Unsaved company");
  await expect(page).toHaveURL(/#companies$/);
});
