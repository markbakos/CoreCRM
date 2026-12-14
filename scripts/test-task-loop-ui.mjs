import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { startHarness } from "./browser-harness.mjs";

// Reminders, repeats and snoozing in the task editor; following a record and mentioning a teammate.
const harness = await startHarness({
  port: Number(process.env.CORECRM_TASK_LOOP_PORT ?? 43186),
});
try {
  const { admin, errors } = harness;
  const page = await harness.newPage(undefined, { landing: "home" });
  await harness.signIn(page, "owner@example.test");
  const patId = await harness.addMember(
    "pat@example.test",
    "Pat Member",
    "member",
  );

  // A task that reminds an hour before and repeats every two weeks on Mondays and Fridays.
  await page
    .getByRole("button", { name: "New task", exact: true })
    .first()
    .click();
  let editor = page.getByRole("dialog", { name: "New task", exact: true });
  const remind = editor.getByLabel("Remind the assignee");
  const repeats = editor.getByLabel("Repeats");
  await expect(remind).toBeDisabled();
  await expect(repeats).toBeDisabled();
  await editor.getByLabel("What needs to be done").fill("Send the invoice");
  await editor.getByRole("button", { name: "Today", exact: true }).click();
  await editor.getByLabel("Time (optional)").fill("18:00");
  await remind.selectOption("60");
  await repeats.selectOption("week");
  await editor.getByLabel("Every how many weeks").fill("2");
  await editor.getByLabel("Mon", { exact: true }).check();
  await editor.getByLabel("Fri", { exact: true }).check();
  await editor.getByLabel("Stops").selectOption("count");
  await editor.getByLabel("Number of times").fill("3");
  await editor.getByRole("button", { name: "Save task", exact: true }).click();
  await expect(editor).not.toBeVisible();
  const today = page.getByRole("region", { name: "Today", exact: true });
  await expect(today).toContainText("Send the invoice");
  await expect(today).toContainText("Every 2 weeks on Mon, Fri, 3 times");
  const saved = await admin.query(
    "select remind_before_minutes, recurrence from public.tasks where title = 'Send the invoice'",
  );
  assert.equal(saved.rows[0].remind_before_minutes, 60);
  assert.deepEqual(saved.rows[0].recurrence, {
    unit: "week",
    every: 2,
    weekdays: [1, 5],
    ends: { type: "count", count: 3 },
  });

  // Opening and saving again keeps the reminder and the repeat; the editor shows what was chosen.
  await today.getByRole("button", { name: "Send the invoice" }).click();
  editor = page.getByRole("dialog", { name: "Edit task", exact: true });
  await expect(editor.getByLabel("Remind the assignee")).toHaveValue("60");
  await expect(editor.getByLabel("Repeats")).toHaveValue("week");
  await expect(editor.getByLabel("Every how many weeks")).toHaveValue("2");
  await expect(editor.getByLabel("Mon", { exact: true })).toBeChecked();
  await expect(editor.getByLabel("Tue", { exact: true })).not.toBeChecked();
  await editor
    .getByLabel("What needs to be done")
    .fill("Send the invoice today");
  await editor.getByRole("button", { name: "Save task", exact: true }).click();
  await expect(editor).not.toBeVisible();
  const kept = await admin.query(
    "select remind_before_minutes, recurrence is not null as repeats from public.tasks where title = 'Send the invoice today'",
  );
  assert.deepEqual(kept.rows[0], { remind_before_minutes: 60, repeats: true });

  // Snoozing holds the reminder back and closes the dialog.
  await today.getByRole("button", { name: "Send the invoice today" }).click();
  editor = page.getByRole("dialog", { name: "Edit task", exact: true });
  await editor
    .getByRole("button", { name: "Snooze until tomorrow morning" })
    .click();
  await expect(editor).not.toBeVisible();
  const snoozed = await admin.query(
    "select snoozed_until from public.tasks where title = 'Send the invoice today'",
  );
  assert.ok(snoozed.rows[0].snoozed_until > new Date());
  await today.getByRole("button", { name: "Send the invoice today" }).click();
  editor = page.getByRole("dialog", { name: "Edit task", exact: true });
  await expect(editor.getByText(/Snoozed until/)).toBeVisible();
  // Taking the date away takes the reminder and repeat with it.
  await editor.getByRole("button", { name: "Clear date" }).click();
  await expect(editor.getByLabel("Remind the assignee")).toBeDisabled();
  await expect(editor.getByLabel("Repeats")).toHaveValue("");
  await editor.getByRole("button", { name: "Save task", exact: true }).click();
  await expect(editor).not.toBeVisible();
  const cleared = await admin.query(
    "select remind_before_minutes, recurrence, snoozed_until from public.tasks where title = 'Send the invoice today'",
  );
  assert.deepEqual(cleared.rows[0], {
    remind_before_minutes: null,
    recurrence: null,
    snoozed_until: null,
  });

  // Following a deal and mentioning a teammate in a note.
  await page.getByRole("link", { name: "Pipeline", exact: true }).click();
  await page.getByRole("button", { name: "New deal", exact: true }).click();
  editor = page.getByRole("dialog", { name: "New deal", exact: true });
  await editor.getByLabel("Deal name").fill("Acme renewal");
  await editor.getByRole("button", { name: "Save deal", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await page.locator("button.action-card", { hasText: "Acme renewal" }).click();
  editor = page.getByRole("dialog", { name: "Acme renewal", exact: true });
  await editor.getByRole("tab", { name: "Activity" }).click();
  const follow = editor.getByRole("button", { name: "Follow", exact: true });
  await follow.click();
  await expect(
    editor.getByRole("button", { name: "Following" }),
  ).toHaveAttribute("aria-pressed", "true");
  assert.equal(
    (
      await admin.query("select 1 from public.watches where user_id = $1", [
        harness.ownerId,
      ])
    ).rowCount,
    1,
  );
  await editor.getByLabel("Mention someone").selectOption(patId);
  await expect(editor.getByLabel("Add to the timeline")).toHaveValue(
    "@Pat Member ",
  );
  await editor
    .getByLabel("Add to the timeline")
    .pressSequentially("please take a look");
  await editor.getByRole("button", { name: "Add note", exact: true }).click();
  await expect(editor.getByRole("list", { name: "Timeline" })).toContainText(
    "please take a look",
  );
  const mention = await admin.query(
    "select title from public.notifications where user_id = $1 and kind = 'mentioned'",
    [patId],
  );
  assert.equal(mention.rowCount, 1);
  // Deleting the @Name from the text drops the mention.
  await editor.getByLabel("Mention someone").selectOption(patId);
  await editor.getByLabel("Add to the timeline").fill("no mention now");
  await editor.getByRole("button", { name: "Add note", exact: true }).click();
  await expect(editor.getByRole("list", { name: "Timeline" })).toContainText(
    "no mention now",
  );
  assert.equal(
    (
      await admin.query(
        "select 1 from public.notifications where user_id = $1 and kind = 'mentioned'",
        [patId],
      )
    ).rowCount,
    1,
  );
  await editor.getByRole("button", { name: "Following" }).click();
  await expect(
    editor.getByRole("button", { name: "Follow", exact: true }),
  ).toBeVisible();

  assert.deepEqual(errors, []);
  console.log(
    "Task loop browser workflow passed: reminder offset and repeat rule saved and reloaded, snooze, date removal clearing both, follow toggle, mentions in notes.",
  );
} finally {
  await harness.close();
}
