import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile, mkdir } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { Pool } from "pg";
import { chromium, expect } from "@playwright/test";
import { createAuth } from "../server/dist/auth.js";
import { buildServer } from "../server/dist/server.js";
import { provisionOwner } from "../server/dist/provision-owner.js";

if (!process.env.DATABASE_URL)
  throw new Error(
    "Set an installer DATABASE_URL. This test uses a uniquely named temporary database.",
  );
const suffix = randomUUID().replaceAll("-", "");
const database = `browser_test_${suffix}`,
  login = `browser_${suffix}`;
const installer = new Pool({ connectionString: process.env.DATABASE_URL });
const password = randomBytes(24).toString("hex"),
  dbPassword = randomBytes(24).toString("hex");
const port = Number(process.env.CORECRM_BROWSER_PORT ?? 43175),
  origin = `http://127.0.0.1:${port}`;
let admin, runtime, app, browser;
let passed = false;
try {
  await installer.query(`create database ${database}`);
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${database}`;
  admin = new Pool({ connectionString: url.toString() });
  await admin.query(
    await readFile(new URL("../server/schema.sql", import.meta.url), "utf8"),
  );
  await provisionOwner(admin, {
    workspace: "Acme workspace",
    name: "Test Owner",
    email: "owner@example.test",
    password,
  });
  const workspace = (await admin.query("select id from public.workspaces"))
    .rows[0].id;
  await installer.query(`create role ${login} login password '${dbPassword}'`);
  await installer.query(`grant corecrm_runtime to ${login}`);
  url.username = login;
  url.password = dbPassword;
  runtime = new Pool({ connectionString: url.toString(), max: 5 });
  app = await buildServer({
    checkDatabase: async () => undefined,
    staticRoot: fileURLToPath(new URL("../dist", import.meta.url)),
    identity: {
      auth: createAuth({
        pool: runtime,
        origin,
        secret: randomBytes(32).toString("hex"),
      }),
      pool: runtime,
      origin,
    },
  });
  await app.listen({ host: "127.0.0.1", port });
  browser = await chromium.launch({
    executablePath:
      process.env.CHROMIUM_PATH ||
      (process.env.CI ? undefined : "/opt/brave-bin/brave"),
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  await page.context().addInitScript(() => {
    try {
      localStorage.setItem("corecrm:landing", "pipeline");
    } catch {
      // about:blank has no storage.
    }
  });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin);
  await expect(
    page.getByRole("heading", { name: "Sign in to CoreCRM" }),
  ).toBeVisible();
  if (process.env.SCREENSHOT_DIR) {
    await mkdir(process.env.SCREENSHOT_DIR, { recursive: true });
    await page.screenshot({
      path: join(process.env.SCREENSHOT_DIR, "sign-in.png"),
    });
  }
  await page.getByLabel("Email", { exact: true }).fill("owner@example.test");
  await page.getByLabel("Password", { exact: true }).fill("incorrect-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Email or password is incorrect",
  );
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Pipeline", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Companies", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Companies", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "No records yet" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "New company", exact: true })
    .first()
    .click();
  let editor = page.getByRole("dialog", { name: "New company", exact: true });
  await editor
    .getByLabel("Company name", { exact: true })
    .fill("Zeta customer");
  await editor.getByLabel("Domain", { exact: true }).fill("zeta.example");
  let release;
  const blocked = new Promise((resolve) => {
    release = resolve;
  });
  let posts = 0;
  const hold = async (route) => {
    if (route.request().method() === "POST") {
      posts++;
      await blocked;
    }
    await route.continue();
  };
  await page.route("**/api/workspaces/*/companies", hold);
  await editor
    .getByRole("button", { name: "Save company", exact: true })
    .click();
  await expect(editor).toHaveAttribute("aria-busy", "true");
  await expect(
    editor.getByRole("button", { name: "Close editor" }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(editor).toBeVisible();
  assert.equal(posts, 1);
  release();
  await expect(editor).not.toBeVisible();
  await page.unroute("**/api/workspaces/*/companies", hold);
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Zeta customer", exact: true }),
  ).toBeVisible();
  const company = (
    await admin.query(
      "select id from public.companies where workspace_id=$1 and name='Zeta customer'",
      [workspace],
    )
  ).rows[0];
  await page
    .getByRole("button", { name: "Zeta customer", exact: true })
    .click();
  editor = page.getByRole("dialog", { name: "Zeta customer", exact: true });
  await admin.query(
    "update public.companies set industry='Server change' where id=$1",
    [company.id],
  );
  await editor.getByLabel("Industry", { exact: true }).fill("My draft");
  await editor
    .getByRole("button", { name: "Save company", exact: true })
    .click();
  await expect(editor.getByRole("alert")).toContainText("This record changed");
  await expect(editor.getByLabel("Industry", { exact: true })).toHaveValue(
    "My draft",
  );
  assert.equal(
    (
      await admin.query("select industry from public.companies where id=$1", [
        company.id,
      ])
    ).rows[0].industry,
    "Server change",
  );
  page.once("dialog", (dialog) => dialog.accept());
  await editor
    .getByRole("button", { name: "Load latest version", exact: true })
    .click();
  await expect(editor.getByLabel("Industry", { exact: true })).toHaveValue(
    "Server change",
  );
  await expect(editor.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Close editor" }).click();

  // A successful create with a lost response must not create a second record on retry.
  await page
    .getByRole("button", { name: "New company", exact: true })
    .first()
    .click();
  editor = page.getByRole("dialog", { name: "New company", exact: true });
  await editor
    .getByLabel("Company name", { exact: true })
    .fill("Retry customer");
  let lose = true;
  const lostResponse = async (route) => {
    if (lose && route.request().method() === "POST") {
      lose = false;
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  };
  await page.route("**/api/workspaces/*/companies", lostResponse);
  await editor
    .getByRole("button", { name: "Save company", exact: true })
    .click();
  await expect(editor.getByRole("alert")).toContainText("Cannot reach CoreCRM");
  await expect(editor.getByLabel("Company name", { exact: true })).toHaveValue(
    "Retry customer",
  );
  await admin.query(
    "update public.companies set industry='Collaborator edit' where name='Retry customer'",
  );
  await editor
    .getByRole("button", { name: "Save company", exact: true })
    .click();
  await expect(editor).not.toBeVisible();
  await page.unroute("**/api/workspaces/*/companies", lostResponse);
  assert.equal(
    (
      await admin.query(
        "select count(*)::int as n from public.companies where name='Retry customer'",
      )
    ).rows[0].n,
    1,
  );
  for (let i = 0; i < 30; i++)
    await admin.query(
      "insert into public.companies(workspace_id,name) values($1,$2)",
      [workspace, `Alpha ${String(i).padStart(2, "0")}`],
    );
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Alpha 00", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Alpha 25", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Page 2 · 32 records", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Search companies", { exact: true }).fill("zeta");
  await expect(
    page.getByRole("button", { name: "Zeta customer", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Page 1 · 1 records", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByLabel("Search companies", { exact: true }),
  ).toHaveValue("zeta");
  await expect(
    page.getByRole("button", { name: "Zeta customer", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Contacts", exact: true }).click();
  await page
    .getByRole("button", { name: "New contact", exact: true })
    .first()
    .click();
  editor = page.getByRole("dialog", { name: "New contact", exact: true });
  await editor
    .getByLabel("Contact name", { exact: true })
    .fill("Taylor Contact");
  await editor.getByLabel("Email", { exact: true }).fill("taylor@example.test");
  await editor
    .getByRole("button", { name: "Choose company: No company", exact: true })
    .click();
  const picker = page.getByRole("dialog", {
    name: "Choose company",
    exact: true,
  });
  await picker.getByLabel("Find company", { exact: true }).fill("zeta");
  await picker.getByLabel("Find company", { exact: true }).press("Enter");
  await expect(editor).toBeVisible();
  await expect(picker).toBeVisible();
  await picker
    .getByRole("button", { name: "Zeta customer", exact: true })
    .click();
  await editor
    .getByRole("button", { name: "Save contact", exact: true })
    .click();
  await expect(editor).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "Taylor Contact", exact: true }),
  ).toBeVisible();
  assert.equal(
    (
      await admin.query(
        "select company_id from public.contacts where name='Taylor Contact'",
      )
    ).rows[0].company_id,
    company.id,
  );
  await page
    .getByRole("button", { name: "Taylor Contact", exact: true })
    .click();
  editor = page.getByRole("dialog", { name: "Taylor Contact", exact: true });
  await editor.getByLabel("Job title", { exact: true }).fill("Account lead");
  let prompts = 0;
  const dismissPrompt = (dialog) => {
    prompts += 1;
    void dialog.dismiss();
  };
  page.on("dialog", dismissPrompt);
  await page.goBack();
  await expect.poll(() => prompts).toBe(1);
  await expect(editor).toBeVisible();
  await expect(page).toHaveURL(/#contacts/);
  await expect(editor.getByLabel("Job title", { exact: true })).toHaveValue(
    "Account lead",
  );
  page.off("dialog", dismissPrompt);
  await admin.query("delete from public.auth_sessions");
  await editor
    .getByRole("button", { name: "Save contact", exact: true })
    .click();
  await expect(editor.getByRole("alert")).toContainText("session has expired");
  await editor
    .getByRole("button", { name: "Sign in again", exact: true })
    .click();
  const reauth = page.getByRole("dialog", {
    name: "Sign in again",
    exact: true,
  });
  await reauth.getByLabel("Password", { exact: true }).fill(password);
  await reauth.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(reauth).not.toBeVisible();
  await expect(editor.getByLabel("Job title", { exact: true })).toHaveValue(
    "Account lead",
  );
  await editor
    .getByRole("button", { name: "Save contact", exact: true })
    .click();
  await expect(editor).not.toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  if (process.env.SCREENSHOT_DIR)
    await page.screenshot({
      path: join(process.env.SCREENSHOT_DIR, "contacts-mobile.png"),
    });
  await page.setViewportSize({ width: 1440, height: 1000 });
  if (process.env.SCREENSHOT_DIR)
    await page.screenshot({
      path: join(process.env.SCREENSHOT_DIR, "contacts-desktop.png"),
    });
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Sign in to CoreCRM" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Sign in to CoreCRM" }),
  ).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill("owner@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Account menu" }),
  ).toBeVisible();
  await page.context().clearCookies();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    page.getByRole("heading", { name: "Sign in to CoreCRM" }),
  ).toBeVisible();
  assert.deepEqual(errors, []);
  passed = true;
  console.log(
    "Signed-in browser workflow passed: login, empty workspace, durable records/reload, pending guard, conflicts, lost-response retry, server search/pagination, company picker, session recovery with retained draft, mobile layout and logout.",
  );
} finally {
  // Shutting down can occasionally hang on an open connection; a passed run must not wait for it forever.
  setTimeout(() => process.exit(passed ? 0 : 1), 60_000).unref();
  await browser?.close();
  await app?.close();
  await runtime?.end();
  await admin?.end();
  for (let i = 0; i < 50; i++) {
    if (
      (
        await installer.query(
          "select count(*)::int as n from pg_stat_activity where datname=$1",
          [database],
        )
      ).rows[0].n === 0
    )
      break;
    await delay(100);
  }
  await installer.query(`drop database if exists ${database}`);
  await installer.query(`drop role if exists ${login}`);
  await installer.end();
}
