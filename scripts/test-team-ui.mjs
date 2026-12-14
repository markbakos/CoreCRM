import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { startHarness } from "./browser-harness.mjs";

const harness = await startHarness({
  port: Number(process.env.CORECRM_TEAM_PORT ?? 43177),
});
try {
  const { admin, origin, workspaceId, ownerId, errors } = harness;
  const joinPassword = "a-brand-new-password-1";
  const owner = await harness.newPage();
  await harness.signIn(owner, "owner@example.test");
  const go = async (page, name) => {
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("link", { name, exact: true }).click();
  };
  const settingsTab = async (page, name) => {
    await page
      .getByRole("navigation", { name: "Settings sections" })
      .getByRole("link", { name, exact: true })
      .click();
  };

  // General settings: rename the workspace and change the default currency.
  await go(owner, "Settings");
  await expect(
    owner.getByRole("heading", { name: "Settings", exact: true }),
  ).toBeVisible();
  await owner.getByLabel("Workspace name").fill("Acme Ltd");
  await owner.getByLabel("Default currency").selectOption("GBP");
  await owner
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(
    owner.getByRole("status").filter({ hasText: "Settings saved." }),
  ).toBeVisible();
  await expect(owner.locator(".workspace-label")).toContainText("Acme Ltd");
  const saved = (
    await admin.query("select name, default_currency from public.workspaces")
  ).rows[0];
  assert.deepEqual(saved, { name: "Acme Ltd", default_currency: "GBP" });

  // Pipeline stages: add, rename, reorder, remove.
  await settingsTab(owner, "Pipelines");
  await owner.getByRole("button", { name: "Add stage", exact: true }).click();
  await owner.getByLabel("Stage 7 name").fill("Demo");
  await owner
    .getByRole("button", { name: "Move Demo up", exact: true })
    .click();
  await owner
    .getByRole("button", { name: "Move Demo up", exact: true })
    .click();
  await owner
    .getByRole("button", { name: "Move Demo up", exact: true })
    .click();
  await owner
    .getByRole("button", { name: "Move Demo up", exact: true })
    .click();
  await owner.getByLabel("Stage 3 name").fill("Demo booked");
  await owner
    .getByRole("button", { name: "Remove Negotiation", exact: true })
    .click();
  await owner
    .getByRole("button", { name: "Save pipeline", exact: true })
    .click();
  await expect
    .poll(async () =>
      (
        await admin.query(
          "select name from public.pipeline_stages order by position",
        )
      ).rows.map((r) => r.name),
    )
    .toEqual(["New", "Qualified", "Demo booked", "Proposal", "Won", "Lost"]);
  await expect(
    owner.getByRole("button", { name: "Save pipeline", exact: true }),
  ).toBeDisabled();
  await owner.getByRole("button", { name: "Add stage", exact: true }).click();
  await owner.getByLabel("Stage 7 name").fill("new");
  await owner
    .getByRole("button", { name: "Save pipeline", exact: true })
    .click();
  await expect(owner.getByRole("alert")).toContainText(
    "Stage names must be different",
  );
  await owner
    .getByRole("button", { name: "Discard changes", exact: true })
    .click();

  // Stalled deals: a number of days turns the flag on, and saving the stages again leaves it alone.
  await owner.getByLabel("Flag deals with no activity after (days)").fill("14");
  await owner
    .getByRole("button", { name: "Save pipeline", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (
          await admin.query(
            "select stalled_after_days as d from public.pipelines limit 1",
          )
        ).rows[0].d,
    )
    .toBe(14);
  await expect(
    owner.getByLabel("Flag deals with no activity after (days)"),
  ).toHaveValue("14");
  await owner.getByLabel("Flag deals with no activity after (days)").fill("");
  await owner
    .getByRole("button", { name: "Save pipeline", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (
          await admin.query(
            "select stalled_after_days as d from public.pipelines limit 1",
          )
        ).rows[0].d,
    )
    .toBe(null);

  // Invite a teammate and share the link.
  await settingsTab(owner, "Team");
  await owner.getByLabel("Email address").fill("sam@example.test");
  await owner.getByLabel("Role").selectOption("member");
  await owner
    .getByRole("button", { name: "Create invitation link", exact: true })
    .click();
  const link = await owner.getByLabel("Invitation link").inputValue();
  assert.ok(link.startsWith(`${origin}/#join=`));
  await expect(owner.getByText("sam@example.test · Member")).toBeVisible();

  // The teammate opens the link in a fresh browser, creates an account and lands in the workspace.
  const sam = await harness.newPage();
  await sam.goto("about:blank");
  await sam.goto(link);
  await expect(
    sam.getByRole("heading", { name: "Join Acme Ltd" }),
  ).toBeVisible();
  assert.ok(
    !sam.url().includes("join="),
    "The token is removed from the address bar",
  );
  await sam.getByLabel("Your name").fill("Sam Seller");
  await sam.getByLabel("Choose a password").fill("short");
  await sam.getByLabel("Confirm password").fill("short");
  await sam.getByRole("button", { name: "Create account and join" }).click();
  await expect(sam.getByRole("alert")).toContainText("at least 12 characters");
  await sam.getByLabel("Choose a password").fill(joinPassword);
  await sam.getByLabel("Confirm password").fill(joinPassword);
  await sam.getByRole("button", { name: "Create account and join" }).click();
  await expect(
    sam.getByRole("heading", { name: "Pipeline", exact: true }),
  ).toBeVisible();
  await expect(sam.getByRole("button", { name: "Account menu" })).toContainText(
    "Sam Seller",
  );
  const reused = await harness.newPage();
  await reused.goto(link);
  await expect(
    reused.getByRole("heading", { name: "Invitation unavailable" }),
  ).toBeVisible();
  const bad = await harness.newPage();
  await bad.goto(`${origin}/#join=${"A".repeat(43)}`);
  await expect(
    bad.getByRole("heading", { name: "Invitation unavailable" }),
  ).toBeVisible();

  // Invited members get a short welcome, not the owner checklist.
  const welcome = sam.getByRole("region", { name: "Welcome" });
  await expect(welcome).toContainText("Welcome to Acme Ltd");
  await expect(
    sam.getByRole("region", { name: "Getting started" }),
  ).toHaveCount(0);
  await welcome.getByRole("button", { name: "Got it" }).click();
  await expect(welcome).toHaveCount(0);

  // Members see the new stages but cannot manage the workspace.
  for (const name of ["New", "Qualified", "Demo booked", "Proposal"])
    await expect(sam.getByRole("region", { name, exact: true })).toBeVisible();
  await go(sam, "Settings");
  await settingsTab(sam, "Pipelines");
  await expect(
    sam.getByText("Only workspace owners and admins can edit pipelines."),
  ).toBeVisible();
  await expect(sam.getByRole("button", { name: "Save pipeline" })).toHaveCount(
    0,
  );
  await settingsTab(sam, "Team");
  await expect(
    sam.getByText("Only workspace owners and admins can invite people"),
  ).toBeVisible();
  await expect(sam.getByLabel("Email address")).toHaveCount(0);

  // The teammate works a deal; the owner sees it.
  await go(sam, "Pipeline");
  await sam.getByRole("button", { name: "New deal", exact: true }).click();
  let editor = sam.getByRole("dialog", { name: "New deal", exact: true });
  await expect(editor.getByLabel("Currency")).toHaveValue("GBP");
  await editor.getByLabel("Deal name").fill("Sam's deal");
  await editor.getByLabel("Deal value").fill("750");
  await editor.getByRole("button", { name: "Save deal", exact: true }).click();
  await expect(
    sam
      .getByRole("region", { name: "New", exact: true })
      .locator("button.action-card", { hasText: "Sam's deal" }),
  ).toBeVisible();
  await go(owner, "Pipeline");
  await owner
    .getByLabel("Filter by owner")
    .selectOption({ label: "Sam Seller" });
  await expect(owner.locator("button.action-card")).toHaveCount(1);
  await expect(owner.locator("button.action-card")).toContainText("Sam's deal");

  // The owner removes Sam and hands the deal over.
  await go(owner, "Settings");
  await settingsTab(owner, "Team");
  await owner
    .getByRole("button", { name: "Remove Sam Seller", exact: true })
    .click();
  const removal = owner.getByRole("dialog", {
    name: "Remove Sam Seller",
    exact: true,
  });
  await expect(removal).toContainText("owns 1 open deal");
  await removal
    .getByLabel("Give these deals to")
    .selectOption({ label: "Test Owner" });
  await removal
    .getByRole("button", { name: "Remove member", exact: true })
    .click();
  await expect(removal).not.toBeVisible();
  await expect(owner.getByRole("cell", { name: "Sam Seller" })).toHaveCount(0);
  assert.equal(
    (
      await admin.query(
        "select owner_id from public.deals where title = 'Sam''s deal'",
      )
    ).rows[0].owner_id,
    ownerId,
  );
  await sam.reload();
  await expect(sam.getByText("no active workspace membership")).toBeVisible();

  // Ownership transfer needs the owner's password and updates the sidebar role.
  await harness.addMember("pat@example.test", "Pat Partner", "admin");
  await owner.reload();
  await expect(owner.getByRole("table")).toContainText("Pat Partner");
  await owner.getByRole("button", { name: "Make owner" }).click();
  const transfer = owner.getByRole("dialog", {
    name: "Make Pat Partner the owner",
    exact: true,
  });
  await transfer.getByLabel("Your password").fill("not-the-right-password");
  await transfer
    .getByRole("button", { name: "Transfer ownership", exact: true })
    .click();
  await expect(transfer.getByRole("alert")).toContainText(
    "password is incorrect",
  );
  await transfer.getByLabel("Your password").fill(harness.password);
  await transfer
    .getByRole("button", { name: "Transfer ownership", exact: true })
    .click();
  await expect(transfer).not.toBeVisible();
  await expect(owner.locator(".workspace-label")).toContainText("admin");
  const roles = (
    await admin.query(
      "select u.email, m.role from public.workspace_members m join public.auth_users u on u.id = m.user_id order by u.email",
    )
  ).rows;
  assert.deepEqual(roles, [
    { email: "owner@example.test", role: "admin" },
    { email: "pat@example.test", role: "owner" },
  ]);

  await owner.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await owner.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "Settings fit a phone screen",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Team and settings browser workflow passed: workspace settings, pipeline stage editing, invitation link, token removal, account creation, member limits, shared deal work, removal with reassignment, immediate access loss, password-checked ownership transfer and mobile layout.",
  );
} finally {
  await harness.close();
}
