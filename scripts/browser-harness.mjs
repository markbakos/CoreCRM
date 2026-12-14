import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { chromium, expect } from "@playwright/test";
import { hashPassword } from "better-auth/crypto";
import { createAuth } from "../server/dist/auth.js";
import { buildServer } from "../server/dist/server.js";
import { provisionOwner } from "../server/dist/provision-owner.js";

// Starts a temporary database, the built server and a browser for end-to-end checks.
export async function startHarness({
  port = 43176,
  provision = true,
  setupCode,
} = {}) {
  if (!process.env.DATABASE_URL)
    throw new Error(
      "Set an installer DATABASE_URL. This test uses a uniquely named temporary database.",
    );
  const suffix = randomUUID().replaceAll("-", "");
  const database = `browser_test_${suffix}`;
  const login = `browser_${suffix}`;
  const installer = new Pool({ connectionString: process.env.DATABASE_URL });
  const password = randomBytes(24).toString("hex");
  const dbPassword = randomBytes(24).toString("hex");
  const origin = `http://127.0.0.1:${port}`;
  const resources = { installer, database, login };
  try {
    await installer.query(`create database ${database}`);
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = `/${database}`;
    resources.admin = new Pool({ connectionString: url.toString() });
    const admin = resources.admin;
    await admin.query(
      await readFile(new URL("../server/schema.sql", import.meta.url), "utf8"),
    );
    if (provision)
      await provisionOwner(admin, {
        workspace: "Acme workspace",
        name: "Test Owner",
        email: "owner@example.test",
        password,
      });
    const { workspace_id: workspaceId, user_id: ownerId } = provision
      ? (
          await admin.query(
            "select workspace_id, user_id from public.workspace_members",
          )
        ).rows[0]
      : {};
    await installer.query(
      `create role ${login} login password '${dbPassword}'`,
    );
    await installer.query(`grant corecrm_runtime to ${login}`);
    url.username = login;
    url.password = dbPassword;
    resources.runtime = new Pool({ connectionString: url.toString(), max: 5 });
    const mailSecret = randomBytes(32).toString("hex");
    resources.app = await buildServer({
      checkDatabase: async () => undefined,
      staticRoot: fileURLToPath(new URL("../dist", import.meta.url)),
      identity: {
        auth: createAuth({
          pool: resources.runtime,
          origin,
          secret: randomBytes(32).toString("hex"),
        }),
        pool: resources.runtime,
        origin,
        setupCode,
      },
      mail: { secret: mailSecret, server: null },
    });
    // The fixed ports sit in the range the system hands out to outgoing connections, so one may be briefly taken.
    for (let attempt = 0; ; attempt++) {
      try {
        await resources.app.listen({ host: "127.0.0.1", port });
        break;
      } catch (error) {
        if (error?.code !== "EADDRINUSE" || attempt >= 20) throw error;
        await delay(500);
      }
    }
    resources.browser = await chromium.launch({
      executablePath:
        process.env.CHROMIUM_PATH ||
        (process.env.CI ? undefined : "/opt/brave-bin/brave"),
      args: ["--no-sandbox"],
    });

    const errors = [];
    // Older suites expect the pipeline first; pass landing: "home" to see My day.
    async function newPage(
      viewport = { width: 1440, height: 1000 },
      { landing = "pipeline" } = {},
    ) {
      const context = await resources.browser.newContext({ viewport });
      await context.addInitScript((value) => {
        try {
          localStorage.setItem("corecrm:landing", value);
        } catch {
          // about:blank has no storage.
        }
      }, landing);
      const page = await context.newPage();
      page.setDefaultTimeout(7000);
      page.on("pageerror", (error) => errors.push(error.message));
      return page;
    }
    async function signIn(page, email) {
      await page.goto(origin);
      await page.getByLabel("Email", { exact: true }).fill(email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(
        page.getByRole("button", { name: "Account menu" }),
      ).toBeVisible();
    }
    async function addMember(email, name, role = "member") {
      const id = randomUUID();
      await admin.query(
        `insert into public.auth_users (id,name,email,"emailVerified","createdAt","updatedAt") values($1,$2,$3,false,now(),now())`,
        [id, name, email],
      );
      await admin.query(
        `insert into public.auth_accounts (id,"userId","accountId","providerId",password,"createdAt","updatedAt") values($1,$2,$2,'credential',$3,now(),now())`,
        [randomUUID(), id, await hashPassword(password)],
      );
      await admin.query(
        "insert into public.workspace_members(workspace_id,user_id,role) values($1,$2,$3)",
        [workspaceId, id, role],
      );
      return id;
    }
    // POSTs JSON to a workspace route as the signed-in page and returns the parsed body.
    const post = async (page, path, data, id = workspaceId) => {
      const response = await page.request.post(
        `${origin}/api/workspaces/${id}/${path}`,
        { data, headers: { origin } },
      );
      assert.ok(response.ok(), `${response.status()} ${await response.text()}`);
      return response.json();
    };
    return {
      admin,
      runtime: resources.runtime,
      mailSecret,
      origin,
      post,
      password,
      workspaceId,
      ownerId,
      errors,
      newPage,
      signIn,
      addMember,
      close: () => closeHarness(resources),
    };
  } catch (error) {
    await closeHarness(resources);
    throw error;
  }
}

async function closeHarness({
  browser,
  app,
  runtime,
  admin,
  installer,
  database,
  login,
}) {
  await browser?.close();
  await app?.close();
  await runtime?.end();
  await admin?.end();
  for (let i = 0; i < 50; i++) {
    const { rows } = await installer.query(
      "select count(*)::int as n from pg_stat_activity where datname=$1",
      [database],
    );
    if (rows[0].n === 0) break;
    await delay(100);
  }
  await installer.query(`drop database if exists ${database}`);
  await installer.query(`drop role if exists ${login}`);
  await installer.end();
}
