import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { startHarness } from "./browser-harness.mjs";
import { notify } from "../server/dist/notifications.js";

// The notifications page: live arrival, reading, links and settings, as the owner would use them.
const harness = await startHarness({
  port: Number(process.env.CORECRM_NOTIFY_PORT ?? 43181),
});
try {
  const { errors, runtime, workspaceId, ownerId } = harness;
  const page = await harness.newPage();
  await harness.signIn(page, "owner@example.test");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  const main = page.locator("#main");

  // Empty to start with, no badge.
  await nav.getByRole("link", { name: "Notifications" }).click();
  await expect(
    page.getByRole("heading", { name: "Notifications", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Nothing yet")).toBeVisible();
  await expect(
    nav.getByRole("link", { name: /Notifications.*unread/ }),
  ).toHaveCount(0);

  // Something arrives while the page is open: it appears without reloading, with a count in the sidebar.
  const company = await harness.post(page, "companies", {
    name: "Acme Ltd",
    domain: "",
    industry: "",
    notes: "",
    custom: {},
  });
  await notify(runtime, {
    workspaceId,
    userId: ownerId,
    kind: "mentioned",
    title: "Sam mentioned you",
    body: "Please look at this",
    subject: { type: "company", id: company.id },
  });
  await expect(page.getByText("Sam mentioned you")).toBeVisible({
    timeout: 5000,
  });
  await expect(page.getByText("Please look at this")).toBeVisible();
  await expect(
    nav.getByRole("link", { name: /Notifications 1 unread/ }),
  ).toBeVisible();
  await expect(main.getByText("1 unread")).toBeVisible();

  // Opening it reads it and goes to the record.
  await page.getByRole("link", { name: "Sam mentioned you" }).click();
  await expect(page.getByRole("heading", { name: "Acme Ltd" })).toBeVisible();
  await expect(
    nav.getByRole("link", { name: /Notifications.*unread/ }),
  ).toHaveCount(0);

  await page.keyboard.press("Escape");

  // One without a record can be marked read on its own, or all at once.
  await notify(runtime, {
    workspaceId,
    userId: ownerId,
    kind: "watched",
    title: "First",
  });
  await notify(runtime, {
    workspaceId,
    userId: ownerId,
    kind: "watched",
    title: "Second",
  });
  await nav.getByRole("link", { name: /Notifications/ }).click();
  await expect(main.getByText("2 unread")).toBeVisible({ timeout: 5000 });
  await page.getByRole("button", { name: "Mark as read" }).first().click();
  await expect(main.getByText("1 unread")).toBeVisible();
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(main.getByText(/unread/)).toHaveCount(0);

  // Settings: choices are saved and still there after a reload.
  const mentions = page
    .getByRole("group", { name: "In CoreCRM" })
    .getByRole("checkbox", { name: "Someone mentions me" });
  await expect(mentions).toBeChecked();
  await mentions.uncheck();
  await page
    .getByRole("checkbox", { name: "Hold emails and push during quiet hours" })
    .check();
  await page.getByLabel("Quiet from").fill("21:30");
  await page.getByLabel("Quiet until").fill("06:45");
  await page.getByRole("checkbox", { name: /morning summary/ }).check();
  await page.getByLabel("Send it at").fill("07:15");
  await page
    .getByRole("button", { name: "Save notification settings" })
    .click();
  await expect(
    page.getByRole("button", { name: "Save notification settings" }),
  ).toBeEnabled();
  await page.reload();
  await expect(
    page
      .getByRole("group", { name: "In CoreCRM" })
      .getByRole("checkbox", { name: "Someone mentions me" }),
  ).not.toBeChecked();
  await expect(page.getByLabel("Quiet from")).toHaveValue("21:30");
  await expect(page.getByLabel("Quiet until")).toHaveValue("06:45");
  await expect(page.getByLabel("Send it at")).toHaveValue("07:15");

  // Push is offered per device (this browser treats 127.0.0.1 as secure).
  await expect(
    page.getByRole("button", {
      name: "Allow push notifications on this device",
    }),
  ).toBeVisible();

  // On a phone-sized screen everything is reachable.
  const phone = await harness.newPage({ width: 390, height: 800 });
  await harness.signIn(phone, "owner@example.test");
  await phone.goto(`${harness.origin}/#notifications?workspace=${workspaceId}`);
  await expect(
    phone.getByRole("heading", { name: "Notifications", level: 1 }),
  ).toBeVisible();
  await expect(
    phone.getByRole("button", { name: "Save notification settings" }),
  ).toBeVisible();

  assert.deepEqual(errors, []);
  console.log(
    "Notifications browser workflow passed: empty state, live arrival with sidebar count, opening reads and goes to the record, mark one or all as read, settings saved across reload, per-device push offer, phone width.",
  );
} finally {
  await harness.close();
}
