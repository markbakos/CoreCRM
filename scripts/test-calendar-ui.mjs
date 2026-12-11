import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { startHarness } from "./browser-harness.mjs";

// The calendar page: finding tasks by day, moving around with the keyboard, rescheduling and the private feed.
const harness = await startHarness({
  port: Number(process.env.CORECRM_CALENDAR_PORT ?? 43182),
});
try {
  const { errors, workspaceId, ownerId } = harness;
  const page = await harness.newPage();
  await harness.signIn(page, "owner@example.test");
  const day = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const task = (title, dueOn, dueTime = null) =>
    harness.post(page, "tasks", {
      title,
      assigneeId: ownerId,
      dueOn,
      dueTime,
      companyId: null,
      contactId: null,
      dealId: null,
    });
  await task("Send the quote", day(0), "10:00");
  await task("Call Ann", day(2));

  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Calendar" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Calendar", level: 1 }),
  ).toBeVisible();
  const grid = page.getByRole("grid");
  await expect(grid).toBeVisible();

  // Today is selected and its list shows the task.
  await expect(
    page.getByRole("heading", { level: 2, name: /20\d\d/ }).last(),
  ).toBeVisible();
  await expect(
    page.getByRole("form", { name: "Task: Send the quote" }),
  ).toBeVisible();
  await expect(page.getByText("10:00")).toBeVisible();

  // Keyboard: arrows move by day, and the day's list follows. Two days on is the other task.
  const cell = (date) => grid.locator(`button[data-date="${date}"]`);
  await cell(day(0)).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(cell(day(2))).toBeFocused();
  await expect(
    page.getByRole("form", { name: "Task: Call Ann" }),
  ).toBeVisible();
  await expect(
    page.getByRole("form", { name: "Task: Send the quote" }),
  ).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await expect(cell(day(9))).toBeFocused();
  await expect(page.getByText("Nothing planned for this day")).toBeVisible();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");

  // Page Down changes month and keeps focus in the grid; Today comes back.
  const month = await page
    .getByRole("heading", { level: 2 })
    .filter({ hasText: /20\d\d/ })
    .first()
    .textContent();
  await page.keyboard.press("PageDown");
  await expect(
    page
      .getByRole("heading", { level: 2 })
      .filter({ hasText: /20\d\d/ })
      .first(),
  ).not.toHaveText(month ?? "");
  await page.getByRole("button", { name: "Today" }).click();
  await expect(
    page.getByRole("form", { name: "Task: Send the quote" }),
  ).toBeVisible();

  // Rescheduling with the keyboard: pick a date, Move, and the task is on the new day.
  const form = page.getByRole("form", { name: "Task: Send the quote" });
  await form.getByLabel("Move to").fill(day(3));
  await form.getByRole("button", { name: "Move" }).click();
  await expect(
    page.getByRole("form", { name: "Task: Send the quote" }),
  ).toHaveCount(0);
  await cell(day(3)).click();
  await expect(
    page.getByRole("form", { name: "Task: Send the quote" }),
  ).toBeVisible();
  await expect(page.getByText("10:00")).toBeVisible();

  // Finishing a task from here.
  await page
    .getByRole("form", { name: "Task: Send the quote" })
    .getByRole("button", { name: "Mark done" })
    .click();
  await expect(page.getByText("Done")).toBeVisible();

  // Everyone's view includes other people's tasks.
  const member = await harness.addMember(
    "pat@example.test",
    "Pat Member",
    "member",
  );
  await harness.post(page, "tasks", {
    title: "Pat's task",
    assigneeId: member,
    dueOn: day(2),
    dueTime: null,
    companyId: null,
    contactId: null,
    dealId: null,
  });
  await cell(day(2)).click();
  await expect(page.getByText("Pat's task")).toHaveCount(0);
  await page.getByLabel("Show").selectOption("all");
  await expect(page.getByText("Pat's task")).toBeVisible();

  // The private feed: made once, shown once, works without signing in, and can be turned off.
  await page.getByRole("button", { name: "Create a link" }).click();
  const url = await page.getByLabel("Your calendar link").inputValue();
  assert.match(url, /\/api\/calendar\.ics\?token=[\w-]{43}$/);
  const anonymous = await (
    await page.context().browser().newContext()
  ).request.get(url);
  assert.equal(anonymous.status(), 200);
  const text = await anonymous.text();
  assert.match(text, /SUMMARY:Call Ann/);
  assert.doesNotMatch(text, /Pat's task/);
  await page.getByRole("button", { name: "Turn the link off" }).click();
  await expect(
    page.getByRole("button", { name: "Create a link" }),
  ).toBeVisible();
  assert.equal((await page.context().request.get(url)).status(), 404);

  // A phone-sized screen keeps the grid and everything else in reach.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(grid).toBeVisible();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "calendar fits a phone screen",
  );

  assert.deepEqual(errors, []);
  console.log(
    "Calendar browser workflow passed: tasks by day, keyboard movement across days and months, reschedule and finish from the day list, everyone's view, private feed lifecycle, phone width.",
  );
} finally {
  await harness.close();
}
