import { expect, test } from "@playwright/test";

async function openCompanyEditor(page: import("@playwright/test").Page) {
  const openButton = page.getByRole("button", {
    name: "New company",
    exact: true,
  });
  await openButton.click();
  return { dialog: page.getByRole("dialog"), openButton };
}

async function backdropPoint(dialog: import("@playwright/test").Locator) {
  const box = await dialog.boundingBox();
  if (!box) throw new Error("Editor dialog is not visible");
  return { x: box.x - 20, y: box.y + box.height / 2 };
}

async function headerWhitespace(dialog: import("@playwright/test").Locator) {
  const dialogBox = await dialog.boundingBox();
  const headerBox = await dialog.locator(".editor-header").boundingBox();
  if (!dialogBox || !headerBox) throw new Error("Editor header is not visible");
  return {
    x: dialogBox.x + dialogBox.width - 88,
    y: headerBox.y + headerBox.height / 2,
  };
}

test("a clean backdrop dismissal returns focus to the opener", async ({
  page,
}) => {
  await page.goto("/#companies");
  const { dialog, openButton } = await openCompanyEditor(page);
  const { x, y } = await backdropPoint(dialog);
  await page.mouse.click(x, y);
  await expect(dialog).not.toBeVisible();
  await expect(openButton).toBeFocused();
});

test("canceling a dirty backdrop dismissal keeps the draft", async ({
  page,
}) => {
  await page.goto("/#companies");
  const { dialog } = await openCompanyEditor(page);
  await dialog.getByLabel("Company name").fill("Keep this draft");
  page.once("dialog", (confirm) => confirm.dismiss());
  const { x, y } = await backdropPoint(dialog);
  await page.mouse.click(x, y);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Company name")).toHaveValue(
    "Keep this draft",
  );
});

test("accepting a dirty backdrop dismissal closes the editor", async ({
  page,
}) => {
  await page.goto("/#companies");
  const { dialog } = await openCompanyEditor(page);
  await dialog.getByLabel("Company name").fill("Discard this draft");
  page.once("dialog", (confirm) => confirm.accept());
  const { x, y } = await backdropPoint(dialog);
  await page.mouse.click(x, y);
  await expect(dialog).not.toBeVisible();
});

test("an inside click or an inside-to-outside pointer sequence does not dismiss", async ({
  page,
}) => {
  await page.goto("/#companies");
  const { dialog } = await openCompanyEditor(page);
  const inside = await headerWhitespace(dialog);
  await page.mouse.click(inside.x, inside.y);
  await expect(dialog).toBeVisible();

  const outside = await backdropPoint(dialog);
  await page.mouse.move(inside.x, inside.y);
  await page.mouse.down();
  await page.mouse.move(outside.x, outside.y);
  await page.mouse.up();
  await expect(dialog).toBeVisible();
});
