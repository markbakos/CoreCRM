import { expect, test, type Page, type Locator } from "@playwright/test";

// The demo screens load lazily, so wait for the page before reading it.
const ready = (page: Page) =>
  expect(page.getByRole("heading", { name: "Sales pipeline" })).toBeVisible();
const lane = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true });

async function moveWithControls(
  page: Page,
  title: string,
  stage: string,
  beforeTitle?: string,
) {
  await page
    .getByRole("button", { name: `Move ${title}`, exact: true })
    .click();
  const menu = page.getByRole("dialog", { name: `Move ${title}`, exact: true });
  await menu
    .getByRole("combobox", { name: "Destination stage", exact: true })
    .selectOption(stage);
  await menu
    .getByRole("combobox", { name: "Position", exact: true })
    .selectOption(beforeTitle ? { label: `Before ${beforeTitle}` } : "end");
  await menu.getByRole("button", { name: "Move deal", exact: true }).click();
}
async function drag(page: Page, title: string, target: Locator, offsetY = 15) {
  const handle = page.getByRole("button", {
    name: `Drag ${title}`,
    exact: true,
  });
  await handle.scrollIntoViewIfNeeded();
  const source = await handle.boundingBox();
  const destination = await target.boundingBox();
  expect(source).not.toBeNull();
  expect(destination).not.toBeNull();
  await page.mouse.move(
    source!.x + source!.width / 2,
    source!.y + source!.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(source!.x + 15, source!.y + 20, { steps: 8 });
  const board = await page.locator(".board").boundingBox();
  await page.mouse.move(
    destination!.x + destination!.width / 2,
    Math.max(destination!.y + offsetY, board!.y + 12),
    { steps: 20 },
  );
  await page.mouse.up();
}
async function failNextWrite(page: Page) {
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      Storage.prototype.setItem = original;
      if (key === "corecrm-evaluation-v1")
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      return original.call(this, key, value);
    };
  });
}

test("pointer moves between stages, reorders and persists after reload", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await ready(page);
  await drag(
    page,
    "Website redesign",
    lane(page, "Proposal").locator(".sortable-item").first(),
  );
  await expect(
    lane(page, "Proposal").getByText("Website redesign", { exact: true }),
  ).toBeVisible();
  await expect(
    lane(page, "New").getByText("Website redesign", { exact: true }),
  ).toHaveCount(0);
  await drag(
    page,
    "Growth partnership",
    lane(page, "Proposal").locator(".sortable-item").first(),
  );
  await expect(
    lane(page, "Proposal").locator(".action-card-title").first(),
  ).toHaveText("Growth partnership");
  await page.reload();
  await ready(page);
  expect(
    await lane(page, "Proposal")
      .locator(".action-card-title")
      .allTextContents(),
  ).toEqual(["Growth partnership", "Website redesign", "Platform discovery"]);
  expect(errors).toEqual([]);
});

test("empty destination accepts a pointer drop", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  for (const title of [
    "Brand strategy partnership",
    "Website redesign",
    "Customer research sprint",
  ]) {
    await moveWithControls(page, title, "Qualified");
  }
  await expect(
    lane(page, "New").getByText("No deals in this stage"),
  ).toBeVisible();
  await drag(
    page,
    "Brand strategy partnership",
    lane(page, "New").locator(".sortable-group"),
  );
  await expect(
    lane(page, "New").getByText("Brand strategy partnership", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await ready(page);
  await expect(
    lane(page, "New").getByText("Brand strategy partnership", { exact: true }),
  ).toBeVisible();
});

test("move controls preserve filtered-out peers and work on a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await ready(page);
  await page
    .getByRole("combobox", { name: "Filter by owner" })
    .selectOption("Alex Morgan");
  await moveWithControls(
    page,
    "Customer research sprint",
    "New",
    "Brand strategy partnership",
  );
  await page
    .getByRole("combobox", { name: "Filter by owner" })
    .selectOption("all");
  expect(
    await lane(page, "New").locator(".action-card-title").allTextContents(),
  ).toEqual([
    "Customer research sprint",
    "Brand strategy partnership",
    "Website redesign",
  ]);
  await page.reload();
  await ready(page);
  await expect(
    lane(page, "New").locator(".action-card-title").first(),
  ).toHaveText("Customer research sprint");
});

test("failed move controls preserve the card and allow retry", async ({
  page,
}) => {
  await page.goto("/");
  await ready(page);
  await failNextWrite(page);
  await moveWithControls(page, "Brand strategy partnership", "Qualified");
  const menu = page.getByRole("dialog", {
    name: "Move Brand strategy partnership",
    exact: true,
  });
  await expect(menu.getByRole("alert")).toContainText("Could not save");
  await expect(
    lane(page, "New").getByText("Brand strategy partnership", { exact: true }),
  ).toBeVisible();
  await menu.getByRole("button", { name: "Move deal", exact: true }).click();
  await expect(menu).not.toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Move Brand strategy partnership",
      exact: true,
    }),
  ).toBeFocused();
  await expect(
    lane(page, "Qualified").getByText("Brand strategy partnership", {
      exact: true,
    }),
  ).toBeVisible();
});

test("failed drag keeps source order without a browser error", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await ready(page);
  const initial = await lane(page, "New")
    .locator(".action-card-title")
    .allTextContents();
  await failNextWrite(page);
  await drag(
    page,
    "Website redesign",
    lane(page, "Proposal").locator(".sortable-item").first(),
  );
  await expect(page.getByRole("alert")).toContainText("Could not save");
  expect(
    await lane(page, "New").locator(".action-card-title").allTextContents(),
  ).toEqual(initial);
  await page.reload();
  await ready(page);
  expect(
    await lane(page, "New").locator(".action-card-title").allTextContents(),
  ).toEqual(initial);
  expect(errors).toEqual([]);
});

test("keyboard drag can move and cancel without opening a record", async ({
  page,
}) => {
  await page.goto("/");
  await ready(page);
  const handle = page.getByRole("button", {
    name: "Drag Brand strategy partnership",
    exact: true,
  });
  await handle.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(
    lane(page, "New").getByText("Brand strategy partnership", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await handle.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await expect(
    lane(page, "Qualified").getByText("Brand strategy partnership", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("dropping outside the board cancels the move", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  const initial = await lane(page, "New")
    .locator(".action-card-title")
    .allTextContents();
  const bounds = await page
    .getByRole("button", { name: "Drag Website redesign", exact: true })
    .boundingBox();
  await page.mouse.move(bounds!.x + 10, bounds!.y + 10);
  await page.mouse.down();
  await page.mouse.move(bounds!.x + 30, bounds!.y + 40, { steps: 8 });
  await page.mouse.move(80, 120, { steps: 15 });
  await page.mouse.up();
  expect(
    await lane(page, "New").locator(".action-card-title").allTextContents(),
  ).toEqual(initial);
  expect(
    await page.evaluate(() => localStorage.getItem("corecrm-evaluation-v1")),
  ).toBeNull();
});

test("touch handle moves a deal between visible phone lanes", async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({
    baseURL,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  try {
    await page.goto("/");
    await ready(page);
    const handle = await page
      .getByRole("button", {
        name: "Drag Brand strategy partnership",
        exact: true,
      })
      .boundingBox();
    const target = await lane(page, "Qualified")
      .locator(".sortable-item")
      .first()
      .boundingBox();
    const session = await page.context().newCDPSession(page);
    const x = handle!.x + handle!.width / 2;
    const y = handle!.y + handle!.height / 2;
    const targetX = Math.min(target!.x + target!.width / 2, 375);
    const targetY = target!.y + 20;
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    await page.waitForTimeout(250);
    for (let step = 1; step <= 15; step++) {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [
          {
            x: x + ((targetX - x) * step) / 15,
            y: y + ((targetY - y) * step) / 15,
          },
        ],
      });
      await page.waitForTimeout(20);
    }
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(
      lane(page, "Qualified").getByText("Brand strategy partnership", {
        exact: true,
      }),
    ).toBeVisible();
    await page.reload();
    await ready(page);
    await expect(
      lane(page, "Qualified").getByText("Brand strategy partnership", {
        exact: true,
      }),
    ).toBeVisible();
  } finally {
    await page.close();
  }
});

test("unchanged movement in a filtered view never reorders hidden peers", async ({
  page,
}) => {
  await page.goto("/");
  await ready(page);
  const initial = await lane(page, "New")
    .locator(".action-card-title")
    .allTextContents();
  await page
    .getByRole("combobox", { name: "Filter by owner" })
    .selectOption("Alex Morgan");
  await page
    .getByRole("button", {
      name: "Move Brand strategy partnership",
      exact: true,
    })
    .click();
  const menu = page.getByRole("dialog", {
    name: "Move Brand strategy partnership",
    exact: true,
  });
  await expect(
    menu.getByRole("combobox", { name: "Position", exact: true }),
  ).toHaveValue("current");
  await menu.getByRole("button", { name: "Move deal", exact: true }).click();
  await expect(menu).not.toBeVisible();
  await page
    .getByRole("combobox", { name: "Filter by owner" })
    .selectOption("all");
  expect(
    await lane(page, "New").locator(".action-card-title").allTextContents(),
  ).toEqual(initial);
  expect(
    await page.evaluate(() => localStorage.getItem("corecrm-evaluation-v1")),
  ).toBeNull();
});

test("stale-tab move rejection explains reload inside the popup", async ({
  page,
}) => {
  await page.goto("/");
  await ready(page);
  await moveWithControls(page, "Brand strategy partnership", "Qualified");
  const external = await page.evaluate(() => {
    const next = JSON.parse(localStorage.getItem("corecrm-evaluation-v1")!);
    next.deals[0].notes = "Changed in another tab";
    const serialized = JSON.stringify(next);
    localStorage.setItem("corecrm-evaluation-v1", serialized);
    return serialized;
  });
  await moveWithControls(page, "Brand strategy partnership", "Proposal");
  const menu = page.getByRole("dialog", {
    name: "Move Brand strategy partnership",
    exact: true,
  });
  await expect(menu.getByRole("alert")).toContainText(
    "Reload to load the latest records",
  );
  await expect(menu.getByRole("alert")).not.toContainText("try again");
  expect(
    await page.evaluate(() => localStorage.getItem("corecrm-evaluation-v1")),
  ).toBe(external);
});

test("short viewport keeps move retry reachable after an error", async ({
  page,
}) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await page.goto("/");
  await ready(page);
  const board = await page.locator(".board").boundingBox();
  expect(board!.height).toBeGreaterThan(160);
  await failNextWrite(page);
  await moveWithControls(page, "Brand strategy partnership", "Qualified");
  const menu = page.getByRole("dialog", {
    name: "Move Brand strategy partnership",
    exact: true,
  });
  await expect(menu.getByRole("alert")).toContainText("Could not save");
  const bounds = await menu.boundingBox();
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(320);
  await menu.getByRole("button", { name: "Move deal", exact: true }).click();
  await expect(menu).not.toBeVisible();
  await expect(
    lane(page, "Qualified").getByText("Brand strategy partnership", {
      exact: true,
    }),
  ).toHaveCount(1);
});

test("drag overlay cannot receive tab focus", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  const handle = page.getByRole("button", {
    name: "Drag Identity refresh",
    exact: true,
  });
  await handle.scrollIntoViewIfNeeded();
  const bounds = await handle.boundingBox();
  await page.mouse.move(bounds!.x + 10, bounds!.y + 10);
  await page.mouse.down();
  await page.mouse.move(bounds!.x - 30, bounds!.y + 25, { steps: 8 });
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(
      () => document.activeElement?.closest('[aria-hidden="true"]') !== null,
    ),
  ).toBe(false);
  await page.keyboard.press("Escape");
  await page.mouse.up();
});
