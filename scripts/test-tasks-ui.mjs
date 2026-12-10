import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { startHarness } from "./browser-harness.mjs";

const harness = await startHarness({
  port: Number(process.env.CORECRM_TASKS_UI_PORT ?? 43184),
});
try {
  const { admin, errors } = harness;
  const page = await harness.newPage(undefined, { landing: "home" });
  await harness.signIn(page, "owner@example.test");

  // My day starts empty and teaches the first step.
  await expect(
    page.getByRole("heading", { name: "My day", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Nothing planned")).toBeVisible();

  // A task from the page, due today.
  await page
    .getByRole("button", { name: "New task", exact: true })
    .first()
    .click();
  let editor = page.getByRole("dialog", { name: "New task", exact: true });
  await editor.getByLabel("What needs to be done").fill("Call Ann");
  await editor.getByRole("button", { name: "Today", exact: true }).click();
  await editor.getByRole("button", { name: "Save task", exact: true }).click();
  await expect(editor).not.toBeVisible();
  const today = page.getByRole("region", { name: "Today", exact: true });
  await expect(today).toContainText("Call Ann");

  // Completing offers an undo.
  await page.getByLabel("Complete: Call Ann").click();
  await expect(page.getByText("Nothing planned")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(today).toContainText("Call Ann");

  // A deal with its own task and a call note.
  await page.getByRole("link", { name: "Pipeline", exact: true }).click();
  await page.getByRole("button", { name: "New deal", exact: true }).click();
  editor = page.getByRole("dialog", { name: "New deal", exact: true });
  await editor.getByLabel("Deal name").fill("Acme renewal");
  await editor.getByRole("button", { name: "Save deal", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await page.locator("button.action-card", { hasText: "Acme renewal" }).click();
  editor = page.getByRole("dialog", { name: "Acme renewal", exact: true });
  await expect(editor.getByRole("tab", { name: "Activity" })).toBeVisible();
  await editor.getByRole("tab", { name: "Activity" }).click();
  await editor.getByLabel("New task").fill("Send quote");
  await editor.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await editor.getByRole("button", { name: "Add", exact: true }).click();
  await expect(editor.getByRole("list").first()).toContainText("Send quote");
  await editor.getByLabel("Add to the timeline").fill("Spoke to the buyer");
  await editor.getByLabel("Kind of entry").selectOption("call");
  await editor.getByRole("button", { name: "Add call", exact: true }).click();
  const timeline = editor.getByRole("list", { name: "Timeline" });
  await expect(timeline).toContainText("Spoke to the buyer");
  await expect(timeline).toContainText("added the task “Send quote”");
  await expect(timeline).toContainText("created this deal");
  await editor.getByRole("button", { name: "Pin note to the top" }).click();
  await expect(timeline.locator(".note-pinned")).toContainText(
    "Spoke to the buyer",
  );
  await editor.getByRole("button", { name: "Close" }).first().click();
  await expect(
    page.locator("button.action-card", { hasText: "Acme renewal" }),
  ).toContainText("Send quote");

  // Search finds it and opens it, and the address returns to the plain page.
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Search CoreCRM" });
  await palette.getByRole("combobox").fill("acme");
  await expect(
    palette.getByRole("option", { name: /Acme renewal/ }),
  ).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("dialog", { name: "Acme renewal", exact: true }),
  ).toBeVisible();
  assert.doesNotMatch(page.url(), /open=/);
  await page.keyboard.press("Escape");

  // The palette also searches note text and offers actions.
  await page.keyboard.press("Control+k");
  await palette.getByRole("combobox").fill("buyer");
  await expect(palette.getByRole("option", { name: /buyer/ })).toBeVisible();
  await palette.getByRole("combobox").fill("new task");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("dialog", { name: "New task", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // The deal's task shows on My day; only tasks on a record reach a timeline.
  await page.getByRole("link", { name: "My day", exact: true }).click();
  await expect(page.getByRole("region", { name: "Next 7 days" })).toContainText(
    "Send quote",
  );
  assert.equal(
    (
      await admin.query(
        "select count(*)::int as n from public.activities where kind = 'task_created'",
      )
    ).rows[0].n,
    1,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Tasks browser workflow passed: My day, quick dates, complete with undo, record tasks, notes and calls, pinning, timeline, deal next task, Ctrl+K search and actions.",
  );
} finally {
  await harness.close();
}
