import { expect, test } from "@playwright/test";

test("canceling history traversal preserves the draft and both history entries", async ({
  page,
}) => {
  await page.goto("/#pipeline");
  await page.getByRole("link", { name: "Contacts", exact: true }).click();
  await page.getByRole("link", { name: "Companies", exact: true }).click();
  await page.getByRole("button", { name: "New company", exact: true }).click();
  const company = page.getByRole("textbox", { name: "Company name" });
  await company.fill("Draft company");

  page.once("dialog", (dialog) => dialog.dismiss());
  await page.goBack();
  await expect(page).toHaveURL(/#companies$/);
  await expect(company).toHaveValue("Draft company");
  await page.getByRole("button", { name: "Save company" }).click();

  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Contacts", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "New contact", exact: true }).click();
  const contact = page.getByRole("textbox", { name: "Contact name" });
  await contact.fill("Draft contact");

  page.once("dialog", (dialog) => dialog.dismiss());
  await page.goForward();
  await expect(page).toHaveURL(/#contacts$/);
  await expect(contact).toHaveValue("Draft contact");
  await page.getByRole("button", { name: "Save contact" }).click();

  await page.goForward();
  await expect(
    page.getByRole("heading", { name: "Companies", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Draft company/ }),
  ).toBeVisible();
});

test("accepting discard on Back closes the deal editor and clears the draft", async ({
  page,
}) => {
  await page.goto("/#contacts");
  await page.getByRole("link", { name: /^Pipeline/ }).click();
  const createDeal = page.getByRole("button", {
    name: "New deal",
    exact: true,
  });
  await createDeal.click();
  const name = page.getByRole("textbox", { name: "Deal name" });
  await name.fill("Discard this deal");

  await Promise.all([
    page.waitForEvent("dialog").then(async (dialog) => {
      expect(dialog.message()).toBe("Discard unsaved changes?");
      await dialog.accept();
    }),
    page.goBack(),
  ]);
  await expect(page).toHaveURL(/#contacts$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goForward();
  await createDeal.click();
  await expect(name).toHaveValue("");
});

test("the skip link moves keyboard focus to main on the current route", async ({
  page,
}) => {
  await page.goto("/#contacts");
  const skipLink = page.getByRole("link", { name: "Skip to content" });
  await skipLink.focus();
  await page.keyboard.press("Enter");

  await expect(page.getByRole("main")).toBeFocused();
  await expect(page).toHaveURL(/#contacts$/);
  await expect(
    page.getByRole("heading", { name: "Contacts", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "New contact", exact: true }),
  ).toBeFocused();
});
