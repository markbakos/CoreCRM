import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { setupLocal } from "./setup-local.mjs";

test("creates private credentials once and never prints them", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "corecrm-setup-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const envPath = join(directory, ".env");

  assert.equal(await setupLocal(directory), "created");
  const original = await readFile(envPath, "utf8");
  assert.match(original, /^POSTGRES_PASSWORD=[0-9a-f]{64}\n$/);
  if (process.platform !== "win32")
    assert.equal((await stat(envPath)).mode & 0o777, 0o600);
  assert.equal(await setupLocal(directory), "existing");
  assert.equal(await readFile(envPath, "utf8"), original);

  const output = execFileSync(
    process.execPath,
    [fileURLToPath(new URL("./setup-local.mjs", import.meta.url))],
    {
      cwd: directory,
      encoding: "utf8",
    },
  );
  assert.doesNotMatch(output, /[0-9a-f]{64}/);
  assert.equal(await readFile(envPath, "utf8"), original);
});

test("CLI creates credentials without printing them", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "corecrm-setup-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const output = execFileSync(
    process.execPath,
    [fileURLToPath(new URL("./setup-local.mjs", import.meta.url))],
    {
      cwd: directory,
      encoding: "utf8",
    },
  );
  const secret = (await readFile(join(directory, ".env"), "utf8"))
    .trim()
    .split("=")[1];
  assert.match(secret, /^[0-9a-f]{64}$/);
  assert.ok(!output.includes(secret));
});
