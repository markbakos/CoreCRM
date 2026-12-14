import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { startHarness } from "./browser-harness.mjs";
import { startFakeSmtp } from "./fake-smtp.mjs";
import { createJobWorker } from "../server/dist/jobs.js";
import { mailJobHandler } from "../server/dist/mail.js";

// Setting up optional email from Settings, as an owner would.
const smtp = await startFakeSmtp();
const harness = await startHarness({
  port: Number(process.env.CORECRM_MAIL_PORT ?? 43179),
});
try {
  const { errors } = harness;
  const page = await harness.newPage();
  await harness.signIn(page, "owner@example.test");
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("link", { name: "Email", exact: true })
    .click();

  // Off by default, and the page says that is fine.
  await expect(
    page.getByText("Email is off. Invitations are shared as links"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send test email" }),
  ).toHaveCount(0);

  // A provider fills in the server details; the help says what to enter.
  await page
    .getByRole("combobox", { name: "Provider" })
    .selectOption({ label: "Gmail or Google Workspace" });
  await expect(
    page.getByRole("textbox", { name: "Server", exact: true }),
  ).toHaveValue("smtp.gmail.com");
  await expect(page.getByRole("spinbutton", { name: "Port" })).toHaveValue(
    "587",
  );
  await expect(page.getByText(/app password/)).toBeVisible();

  // Typing your own works too; a wrong password is explained in plain words.
  await page
    .getByRole("combobox", { name: "Provider" })
    .selectOption({ label: "Other" });
  await page
    .getByRole("textbox", { name: "Server", exact: true })
    .fill("127.0.0.1");
  await page.getByRole("spinbutton", { name: "Port" }).fill(String(smtp.port));
  await page
    .getByRole("combobox", { name: "Security" })
    .selectOption({ label: "None (only on a trusted network)" });
  await page.getByLabel("Username").fill(smtp.user);
  await page.locator('input[type="password"]').fill("wrong");
  await page.getByLabel("Sender name (optional)").fill("Acme CRM");
  await page.getByLabel("Sender address").fill("crm@acme.test");
  await page.getByRole("button", { name: "Save email settings" }).click();
  await expect(
    page.getByText("Email is on with this workspace's settings."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Send test email" }).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "refused the username or password" }),
  ).toBeVisible();

  // Fixing the password and testing again delivers a message to the owner's address.
  await page.locator('input[type="password"]').fill(smtp.pass);
  await page.getByRole("button", { name: "Save email settings" }).click();
  await expect(
    page.getByText("Send a test email to check them."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Send test email" }).click();
  await expect(page.getByText("Sent to owner@example.test.")).toBeVisible();
  assert.equal(smtp.messages.length, 1);
  assert.match(smtp.messages[0].raw, /Subject: CoreCRM test email/);
  await expect(page.getByText("The last test, on").first()).toContainText(
    "worked",
  );
  const log = page.getByRole("table", { name: "Recent emails" });
  await expect(
    log.getByRole("row", { name: /owner@example.test.*test.*sent/ }),
  ).toBeVisible();
  // The saved password is never shown again.
  await expect(page.locator('input[type="password"]')).toHaveValue("");
  await expect(
    page.getByText("A password is saved. Leave this empty to keep it."),
  ).toBeVisible();

  // With email on, the sign-in page offers "Forgot password?" and the emailed link sets a new password.
  const worker = createJobWorker({
    pool: harness.runtime,
    handlers: {
      "mail.send": mailJobHandler(harness.runtime, {
        secret: harness.mailSecret,
        server: null,
      }),
    },
  });
  await harness.addMember("lee@example.test", "Lee Forgetful", "member");
  const lost = await harness.newPage();
  await lost.goto(harness.origin);
  await lost.getByRole("button", { name: "Forgot password?" }).click();
  await lost.getByLabel("Email").fill("lee@example.test");
  await lost.getByRole("button", { name: "Send reset link" }).click();
  await expect(lost.getByText("If that address has an account")).toBeVisible();
  smtp.messages.length = 0;
  await worker.tick();
  assert.equal(smtp.messages.length, 1);
  const link = /(https?:\/\/[^\s"<]+#reset=[A-Za-z0-9_-]{43})/.exec(
    smtp.messages[0].raw.replaceAll("=\r\n", "").replaceAll("=3D", "="),
  )?.[1];
  assert.ok(link, "the email carries the reset link");
  await lost.goto(link);
  await expect(
    lost.getByRole("heading", { name: "Choose a new password" }),
  ).toBeVisible();
  await expect(lost).toHaveURL(harness.origin + "/");
  await lost
    .getByRole("textbox", { name: /^New password/ })
    .fill("a-brand-new-password-7");
  await lost
    .getByRole("textbox", { name: "Repeat the new password" })
    .fill("different-password-77");
  await expect(lost.getByText("The passwords do not match.")).toBeVisible();
  await lost
    .getByRole("textbox", { name: "Repeat the new password" })
    .fill("a-brand-new-password-7");
  await lost.getByRole("button", { name: "Change password" }).click();
  await expect(lost.getByText("Your password was changed.")).toBeVisible();
  await lost.getByRole("button", { name: "Go to sign in" }).click();
  await lost.getByLabel("Email").fill("lee@example.test");
  await lost.getByLabel("Password").fill("a-brand-new-password-7");
  await lost.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    lost.getByRole("button", { name: "Account menu" }),
  ).toBeVisible();

  // Removing the settings turns it off again.
  await page.getByRole("button", { name: "Remove these settings" }).click();
  await expect(page.getByText("Email is off.")).toBeVisible();

  // The health page shows background work to admins, and is not offered to members.
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("link", { name: "Health", exact: true })
    .click();
  await expect(page.getByText("Background work is running.")).toBeVisible();
  await expect(
    page.getByText("The nightly data check has not run yet."),
  ).toBeVisible();
  await expect(page.getByText(/Database version \d+\./)).toBeVisible();

  // A member is told it is not theirs to change.
  await harness.addMember("pat@example.test", "Pat Member", "member");
  const member = await harness.newPage();
  await harness.signIn(member, "pat@example.test");
  await member.getByRole("button", { name: "Account menu" }).click();
  await member.getByRole("link", { name: "Settings", exact: true }).click();
  await member
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("link", { name: "Email", exact: true })
    .click();
  await expect(
    member.getByText("Only owners and admins can change email settings."),
  ).toBeVisible();
  await expect(
    member.getByRole("textbox", { name: "Server", exact: true }),
  ).toHaveCount(0);
  await expect(
    member
      .getByRole("navigation", { name: "Settings sections" })
      .getByRole("link", { name: "Health", exact: true }),
  ).toHaveCount(0);

  assert.deepEqual(errors, []);
  console.log(
    "Email settings browser workflow passed: off by default, provider presets, wrong password explained, test email delivered, saved password hidden, remove, members blocked, health page for admins only.",
  );
} finally {
  await harness.close();
  await smtp.close();
}
