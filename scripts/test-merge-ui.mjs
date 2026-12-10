import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { startHarness } from "./browser-harness.mjs";

const harness = await startHarness({
  port: Number(process.env.CORECRM_MERGE_UI_PORT ?? 43189),
});
try {
  const { errors, origin, workspaceId } = harness;
  const page = await harness.newPage();
  await harness.signIn(page, "owner@example.test");
  const post = async (path, data) => {
    const response = await page.request.post(
      `${origin}/api/workspaces/${workspaceId}/${path}`,
      { data, headers: { origin } },
    );
    assert.ok(response.ok(), `${response.status()} ${await response.text()}`);
    return response.json();
  };
  const company = (name, domain, industry = "", notes = "") =>
    post("companies", { name, domain, industry, notes, archivedAt: null });

  const acme = await company("Acme Inc", "acme.test", "", "First note");
  const twin = await company(
    "Acme Incorporated",
    "www.acme.test",
    "Software",
    "Second note",
  );
  await post("contacts", {
    name: "Ann",
    email: "ann@acme.test",
    phone: "",
    jobTitle: "",
    notes: "",
    companyId: twin.id,
    archivedAt: null,
  });

  await page.goto(`${origin}/#duplicates?workspace=${workspaceId}`);
  await expect(
    page.getByRole("heading", { name: "Duplicates", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: /website/i })).toContainText(
    "Acme Incorporated",
  );

  // Keep the first company, then review the differences and keep the other record's industry and both notes.
  await page.getByLabel("Keep Acme Inc", { exact: true }).check();
  await page.getByRole("button", { name: /^Merge .* into / }).click();
  const dialog = page.getByRole("dialog", { name: /^Merge / });
  await expect(dialog).toContainText("Fields that differ");
  await dialog.getByLabel("Industry: Software").check();
  await dialog.getByLabel("Notes: keep both").check();
  await dialog.getByRole("button", { name: /^Merge into / }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByText("No duplicates found")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Recent merges" }),
  ).toBeVisible();

  // The kept company now has the contact and the combined notes.
  const kept = await (
    await page.request.get(
      `${origin}/api/workspaces/${workspaceId}/companies/${acme.id}`,
    )
  ).json();
  assert.equal(kept.industry, "Software");
  assert.match(kept.notes, /First note[\s\S]*Second note/);
  assert.equal(kept.contactCount, 1);

  // Undo from the list of recent merges brings the other record back.
  await page.getByRole("button", { name: "Undo merge" }).click();
  await expect(page.getByText("Merge undone.")).toBeVisible();
  await expect(page.getByRole("heading", { name: /website/i })).toBeVisible();

  assert.deepEqual(errors, []);
  console.log(
    "Merge browser workflow passed: duplicate groups, field-by-field choices, notes kept together, contacts moved, and undo from recent merges.",
  );
} finally {
  await harness.close();
}
