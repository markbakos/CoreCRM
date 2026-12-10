import assert from "node:assert/strict";
import { writeFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { startHarness } from "./browser-harness.mjs";

const harness = await startHarness({
  port: Number(process.env.CORECRM_TRANSFER_UI_PORT ?? 43190),
});
try {
  const { errors, origin, workspaceId, admin, ownerId } = harness;
  const page = await harness.newPage();
  await harness.signIn(page, "owner@example.test");
  const post = async (path, data, id = workspaceId) => {
    const response = await page.request.post(
      `${origin}/api/workspaces/${id}/${path}`,
      {
        data,
        headers: { origin },
      },
    );
    assert.ok(response.ok(), `${response.status()} ${await response.text()}`);
    return response.json();
  };

  // Something worth moving.
  await post("custom-fields", {
    entity: "company",
    label: "Segment",
    type: "choice",
    options: { choices: [{ label: "SMB" }] },
  });
  const acme = await post("companies", {
    name: "Acme",
    domain: "acme.test",
    industry: "",
    notes: "",
    archivedAt: null,
    custom: { segment: "smb" },
  });
  await post("contacts", {
    name: "Ann",
    email: "ann@acme.test",
    phone: "",
    jobTitle: "",
    notes: "",
    companyId: acme.id,
    archivedAt: null,
    methods: [{ kind: "email", label: "home", value: "ann@home.test" }],
  });

  // Download from the Import and export page.
  await page.goto(`${origin}/#data?workspace=${workspaceId}`);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download workspace file" }).click(),
  ]);
  assert.equal(download.suggestedFilename(), "corecrm-workspace.json");
  const folder = await mkdtemp(join(tmpdir(), "corecrm-"));
  const path = join(folder, "workspace.json");
  await download.saveAs(path);

  // The same workspace refuses to load it again.
  await page.getByLabel("Load a workspace file").setInputFiles(path);
  await page.getByRole("button", { name: "Load workspace.json" }).click();
  await expect(
    page.getByText(/only be loaded into an empty workspace/),
  ).toBeVisible();

  // A second, empty workspace takes it.
  const { rows } = await admin.query(
    "insert into public.workspaces (name) values ('Second') returning id",
  );
  const second = rows[0].id;
  await admin.query(
    "insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'owner')",
    [second, ownerId],
  );
  await page.goto(`${origin}/#data?workspace=${second}`);
  await page.reload();
  await page.getByLabel("Load a workspace file").setInputFiles(path);
  await page.getByRole("button", { name: "Load workspace.json" }).click();
  await expect(
    page.getByText(/Loaded the workspace file: .*1 companies, 1 contacts/),
  ).toBeVisible();
  await page.goto(`${origin}/#contacts?workspace=${second}`);
  await expect(page.getByRole("table")).toContainText("Ann");
  const imported = await (
    await page.request.post(
      `${origin}/api/workspaces/${second}/query/company`,
      { data: {}, headers: { origin } },
    )
  ).json();
  assert.equal(imported.items[0].custom.segment, "smb");
  assert.notEqual(imported.items[0].id, acme.id);

  assert.deepEqual(errors, []);
  console.log(
    "Workspace file browser workflow passed: download, refusal for a workspace that has data, and loading into an empty one.",
  );
} finally {
  await harness.close();
}
