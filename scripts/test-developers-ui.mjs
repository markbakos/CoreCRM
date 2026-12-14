import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { startHarness } from "./browser-harness.mjs";

// Connecting other programs from Settings: making a key that is shown once and works, revoking it, and webhooks with their log.
const harness = await startHarness({
  port: Number(process.env.CORECRM_DEVELOPERS_PORT ?? 43189),
});
try {
  const { errors } = harness;
  const page = await harness.newPage();
  page.on("dialog", (dialog) => void dialog.accept());
  await harness.signIn(page, "owner@example.test");
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("link", { name: "Developers", exact: true })
    .click();

  // Making a key: shown once, with a command that works.
  await expect(page.getByText("No keys yet")).toBeVisible();
  const keyForm = page.getByRole("form", { name: "Make an API key" });
  await keyForm.getByLabel("Name").fill("Nightly report");
  await keyForm.getByRole("button", { name: "Make key" }).click();
  const key = await page.getByRole("textbox", { name: "API key" }).inputValue();
  assert.match(key, /^crm_live_[0-9A-Za-z]{43}$/);
  await expect(page.getByText("it is shown only once")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Try it from a terminal" }),
  ).toContainText("curl -H");
  const whoami = await fetch(
    `${harness.origin}/api/v1/workspaces/${harness.workspaceId}/whoami`,
    { headers: { authorization: `Bearer ${key}` } },
  );
  assert.equal(whoami.status, 200);
  assert.equal((await whoami.json()).key.name, "Nightly report");
  // Read only: writing is refused.
  const write = await fetch(
    `${harness.origin}/api/v1/workspaces/${harness.workspaceId}/companies`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "X" }),
    },
  );
  assert.equal(write.status, 403);

  await page.getByRole("button", { name: "I have copied it" }).click();
  await expect(page.getByRole("textbox", { name: "API key" })).toHaveCount(0);
  const keys = page.getByRole("table", { name: "API keys" });
  await expect(
    keys.getByRole("row", { name: /Nightly report.*Read only.*Active/ }),
  ).toBeVisible();
  await expect(page.getByText(key)).toHaveCount(0);

  // Choosing by kind of data.
  await keyForm
    .getByLabel("Access")
    .selectOption({ label: "Choose by kind of data…" });
  await keyForm.getByLabel("Name").fill("Deal sync");
  await keyForm.getByRole("button", { name: "Make key" }).click();
  await expect(
    page.getByText("Choose at least one thing the key may do."),
  ).toBeVisible();
  await page.getByRole("checkbox", { name: "Deals, Read" }).check();
  await page.getByRole("checkbox", { name: "Deals, Write" }).check();
  await keyForm.getByRole("button", { name: "Make key" }).click();
  const second = await page
    .getByRole("textbox", { name: "API key" })
    .inputValue();
  await page.getByRole("button", { name: "I have copied it" }).click();
  const asDealSync = (path, init) =>
    fetch(
      `${harness.origin}/api/v1/workspaces/${harness.workspaceId}/${path}`,
      {
        ...init,
        headers: {
          authorization: `Bearer ${second}`,
          "content-type": "application/json",
        },
      },
    );
  assert.equal((await asDealSync("contacts")).status, 403);
  assert.equal((await asDealSync("pipelines")).status, 200);

  // Revoking stops it at once.
  await keys
    .getByRole("row", { name: /Nightly report/ })
    .getByRole("button", { name: /Revoke/ })
    .click();
  await expect(
    keys.getByRole("row", { name: /Nightly report.*Revoked/ }),
  ).toBeVisible();
  assert.equal(
    (
      await fetch(
        `${harness.origin}/api/v1/workspaces/${harness.workspaceId}/whoami`,
        { headers: { authorization: `Bearer ${key}` } },
      )
    ).status,
    401,
  );

  // Webhooks: private addresses are refused in plain words; a good one shows its secret once.
  const hookForm = page.getByRole("form", { name: "Add a webhook" });
  await hookForm.getByLabel("Name").fill("Local");
  await hookForm.getByLabel("Address").fill("https://127.0.0.1/hook");
  await hookForm.getByRole("button", { name: "Add webhook" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "private network" }),
  ).toBeVisible();
  await hookForm.getByLabel("Name").fill("Slack alerts");
  await hookForm.getByLabel("Address").fill("https://hooks.example.com/crm");
  await hookForm.getByLabel("Send every kind of change").uncheck();
  await hookForm.getByRole("button", { name: "Add webhook" }).click();
  await expect(
    page.getByText("Choose at least one kind of change"),
  ).toBeVisible();
  await hookForm
    .getByRole("checkbox", { name: "A deal moved to another stage" })
    .check();
  await hookForm.getByRole("button", { name: "Add webhook" }).click();
  const secret = await page
    .getByRole("textbox", { name: "Signing secret" })
    .inputValue();
  assert.match(secret, /^whsec_/);
  await page.getByRole("button", { name: "I have copied it" }).last().click();
  const hooks = page.getByRole("table", { name: "Webhooks" });
  await expect(
    hooks.getByRole("row", { name: /Slack alerts.*1 kinds of change.*On/ }),
  ).toBeVisible();

  // Test event and log.
  await hooks.getByRole("button", { name: /Send test/ }).click();
  const log = page.getByRole("table", { name: "Deliveries to Slack alerts" });
  await expect(
    log.getByRole("row", { name: /webhook.test.*pending/ }),
  ).toBeVisible();
  await hooks.getByRole("button", { name: /Switch off/ }).click();
  await expect(
    hooks.getByRole("row", { name: /Slack alerts.*Off/ }),
  ).toBeVisible();
  await hooks.getByRole("button", { name: /Delete/ }).click();
  await expect(page.getByText("No webhooks yet")).toBeVisible();

  // The audit log shows what was just done, filters, and downloads.
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("link", { name: "Audit log", exact: true })
    .click();
  const audit = page.getByRole("table", { name: "Audit log" });
  await expect(
    audit.getByRole("row", { name: /Made an API key.*Nightly report/ }),
  ).toBeVisible();
  await expect(
    audit.getByRole("row", { name: /Revoked an API key/ }),
  ).toBeVisible();
  await expect(
    audit.getByRole("row", { name: /Added a webhook.*Slack alerts/ }),
  ).toBeVisible();
  await expect(
    audit.getByRole("row", { name: /Nightly report.*API key used/ }),
  ).toBeVisible();
  await page.getByLabel("Show").selectOption({ label: "Webhooks" });
  await expect(audit.getByRole("row", { name: /Made an API key/ })).toHaveCount(
    0,
  );
  await expect(
    audit.getByRole("row", { name: /Deleted a webhook/ }),
  ).toBeVisible();
  const csvLink = page.getByRole("link", { name: "Download as spreadsheet" });
  const csv = await page.request.get(
    harness.origin + (await csvLink.getAttribute("href")),
  );
  assert.equal(csv.status(), 200);
  assert.match(await csv.text(), /Added a webhook|webhook\.created/);
  assert.ok(
    !(await csv.text()).includes("key.created"),
    "the filter applies to the download",
  );

  // A key that needs approval: its change waits in Suggestions until a person decides.
  await page.goto(`${harness.origin}/#settings?section=developers`);
  const approvalForm = page.getByRole("form", { name: "Make an API key" });
  await approvalForm.getByLabel("Name").fill("Assistant");
  await approvalForm.getByLabel("Access").selectOption("write");
  await approvalForm.getByLabel("A person approves its changes first").check();
  await approvalForm.getByRole("button", { name: "Make key" }).click();
  const agentKey = await page
    .getByRole("textbox", { name: "API key" })
    .inputValue();
  await page.getByRole("button", { name: "I have copied it" }).click();
  await expect(
    page.getByRole("row", { name: /Assistant.*changes need approval/ }),
  ).toBeVisible();
  const companies = `${harness.origin}/api/v1/workspaces/${harness.workspaceId}/companies`;
  const asAgent = (payload) =>
    fetch(companies, {
      method: "POST",
      headers: {
        authorization: `Bearer ${agentKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  assert.equal((await asAgent({ name: "Wanted Co" })).status, 202);
  assert.equal((await asAgent({ name: "Unwanted Co" })).status, 202);
  await page.goto(`${harness.origin}/#suggestions`);
  await expect(
    page.getByRole("heading", { name: "Suggestions", level: 1 }),
  ).toBeVisible();
  const wanted = page
    .getByRole("group", { name: /Create a company, asked by Assistant/ })
    .first();
  await expect(wanted).toBeVisible();
  await expect(page.getByRole("link", { name: /Suggestions/ })).toBeVisible();
  const card = page
    .getByRole("group", { name: /asked by Assistant/ })
    .filter({ hasText: /Wanted Co/ });
  await card.getByRole("button", { name: "Edit first" }).click();
  await page
    .getByRole("form", { name: "Edit the suggestion" })
    .getByLabel("Name")
    .fill("Wanted Company");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    card.getByRole("cell", { name: "Wanted Company" }),
  ).toBeVisible();
  await card.getByRole("button", { name: /^Approve/ }).click();
  await expect(card).toHaveCount(0);
  const unwanted = page
    .getByRole("group", { name: /asked by Assistant/ })
    .filter({ hasText: /Unwanted Co/ });
  await unwanted.getByRole("button", { name: /^Reject/ }).click();
  await page
    .getByRole("form", { name: "Reject the suggestion" })
    .getByLabel("Reason")
    .fill("Duplicate");
  await page
    .getByRole("form", { name: "Reject the suggestion" })
    .getByRole("button", { name: "Reject" })
    .click();
  await expect(page.getByText("Nothing waiting")).toBeVisible();
  await page.getByRole("button", { name: "Decided" }).click();
  await expect(page.getByText(/Duplicate/)).toBeVisible();
  const list = await (
    await fetch(companies, { headers: { authorization: `Bearer ${agentKey}` } })
  ).json();
  assert.ok(list.items.some((company) => company.name === "Wanted Company"));
  assert.ok(!list.items.some((company) => company.name === "Unwanted Co"));

  // Connecting an assistant: settings to copy, and a check that a key is accepted.
  await page.goto(`${harness.origin}/#settings?section=developers`);
  await expect(
    page.getByRole("heading", { name: "Connect an assistant" }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Server address" }),
  ).toHaveValue(`${harness.origin}/mcp`);
  await expect(page.getByRole("region", { name: "Claude Code" })).toContainText(
    "claude mcp add --transport http corecrm",
  );
  const check = page.getByRole("form", {
    name: "Check a key with the assistant connector",
  });
  await check.getByLabel("Key to check").fill("crm_live_" + "x".repeat(43));
  await check.getByRole("button", { name: "Check connection" }).click();
  await expect(check.getByText(/did not accept this key/)).toBeVisible();
  await check.getByLabel("Key to check").fill(agentKey);
  await check.getByRole("button", { name: "Check connection" }).click();
  await expect(
    check.getByText(/Connected\. This key is offered \d+ tools/),
  ).toBeVisible();

  // A member never sees the section.
  await harness.addMember("lee@example.test", "Lee Member", "member");
  const member = await harness.newPage();
  await harness.signIn(member, "lee@example.test");
  await member.getByRole("button", { name: "Account menu" }).click();
  await member.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(
    member
      .getByRole("navigation", { name: "Settings sections" })
      .getByRole("link", { name: "Developers" }),
  ).toHaveCount(0);

  // Narrow screens: no sideways scrolling of the page.
  const phone = await harness.newPage({ width: 390, height: 800 });
  await harness.signIn(phone, "owner@example.test");
  await phone.goto(`${harness.origin}/#settings?section=developers`);
  await expect(phone.getByRole("heading", { name: "API keys" })).toBeVisible();
  let overflow = await phone.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(overflow <= 1, `page overflows by ${overflow}px`);
  await phone.goto(`${harness.origin}/#settings?section=audit`);
  await expect(phone.getByRole("heading", { name: "Audit log" })).toBeVisible();
  overflow = await phone.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(overflow <= 1, `audit page overflows by ${overflow}px`);
  await asAgent({ name: "Phone Co" });
  await phone.goto(`${harness.origin}/#suggestions`);
  await expect(phone.getByRole("button", { name: /^Approve/ })).toBeVisible();
  overflow = await phone.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(overflow <= 1, `suggestions page overflows by ${overflow}px`);

  assert.deepEqual(errors, []);
  console.log(
    "Developer settings browser workflow passed: key shown once and working, read-only and custom access, revoke, webhook address checks, signing secret once, test event and log, assistant setup and connection check, approval-mode key with edit, approve and reject in Suggestions, members blocked, phone width.",
  );
} finally {
  await harness.close();
}
