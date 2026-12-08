import { expect, test } from "@playwright/test";

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1024, height: 900 },
  { width: 390, height: 664 },
]) {
  test(`editor keyboard focus stays above save at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await page.getByRole("button", { name: "New deal", exact: true }).click();
    const notes = page.getByRole("textbox", { name: "Notes", exact: true });
    for (
      let index = 0;
      index < 15 &&
      !(await notes.evaluate((node) => node === document.activeElement));
      index++
    ) {
      await page.keyboard.press("Tab");
    }
    await expect(notes).toBeFocused();
    const field = await notes.boundingBox();
    const footer = await page.locator(".editor-footer").boundingBox();
    const header = await page.locator(".editor-header").boundingBox();
    expect(field).not.toBeNull();
    expect(footer).not.toBeNull();
    expect(header).not.toBeNull();
    expect(field!.y).toBeGreaterThanOrEqual(header!.y + header!.height);
    expect(field!.y + field!.height).toBeLessThanOrEqual(footer!.y);
  });
}

test("tablet board scrollbar stays inside the viewport after toolbar wrapping", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto("/");
  const board = page.locator(".board");
  const bounds = await board.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(900);
  expect(
    await board.evaluate((node) => node.scrollWidth > node.clientWidth),
  ).toBe(true);
});
