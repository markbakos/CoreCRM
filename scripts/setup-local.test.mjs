import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmod,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { setupLocal } from "./setup-local.mjs";

const cli = fileURLToPath(new URL("./setup-local.mjs", import.meta.url));

async function temporaryDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), "corecrm-setup-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

function assertGenerated(contents) {
  for (const key of [
    "POSTGRES_PASSWORD",
    "APP_DATABASE_PASSWORD",
    "AUTH_SECRET",
  ]) {
    assert.match(contents, new RegExp(`^${key}=[0-9a-f]{64}$`, "m"));
  }
  assert.match(contents, /^APP_ORIGIN=http:\/\/localhost:3000$/m);
}

test("creates private credentials once and never prints them", async (t) => {
  const directory = await temporaryDirectory(t);
  const envPath = join(directory, ".env");
  const result = spawnSync(process.execPath, [cli], {
    cwd: directory,
    encoding: "utf8",
  });
  assert.equal(result.status, 0);
  const original = await readFile(envPath, "utf8");
  assertGenerated(original);
  for (const value of original
    .trim()
    .split("\n")
    .map((line) => line.split("=")[1])) {
    assert.ok(!result.stdout.includes(value));
    assert.ok(!result.stderr.includes(value));
  }
  if (process.platform !== "win32")
    assert.equal((await stat(envPath)).mode & 0o777, 0o600);
  assert.equal(await setupLocal(directory), "existing");
  assert.equal(await readFile(envPath, "utf8"), original);
});

test("preserves existing settings and appends missing credentials privately", async (t) => {
  const directory = await temporaryDirectory(t);
  const envPath = join(directory, ".env");
  const original =
    "# existing\nPOSTGRES_PASSWORD=abc123\nCORECRM_PORT=4321\nAPP_ORIGIN=http://localhost:4321";
  await writeFile(envPath, original);
  await chmod(envPath, 0o644);
  assert.equal(await setupLocal(directory), "existing");
  const contents = await readFile(envPath, "utf8");
  assert.ok(contents.startsWith(`${original}\n`));
  assert.match(contents, /^APP_DATABASE_PASSWORD=[0-9a-f]{64}$/m);
  assert.match(contents, /^AUTH_SECRET=[0-9a-f]{64}$/m);
  if (process.platform !== "win32")
    assert.equal((await stat(envPath)).mode & 0o777, 0o600);
  await setupLocal(directory);
  assert.equal(await readFile(envPath, "utf8"), contents);
});

test("rejects malformed, duplicate, or unsafe settings without changing contents or revealing them", async (t) => {
  const directory = await temporaryDirectory(t);
  const envPath = join(directory, ".env");
  for (const contents of [
    "POSTGRES_PASSWORD=abc\nPOSTGRES_PASSWORD=secret\n",
    "POSTGRES_PASSWORD=abc\nINVALID KEY=secret\n",
    "POSTGRES_PASSWORD=\n",
    "APP_DATABASE_PASSWORD=unsafe@secret\n",
  ]) {
    await writeFile(envPath, contents);
    const result = spawnSync(process.execPath, [cli], {
      cwd: directory,
      encoding: "utf8",
    });
    assert.notEqual(result.status, 0);
    assert.ok(!result.stdout.includes("secret"));
    assert.ok(!result.stderr.includes("secret"));
    assert.equal(await readFile(envPath, "utf8"), contents);
  }
});

test("derives a missing origin from the configured local port", async (t) => {
  const directory = await temporaryDirectory(t);
  const envPath = join(directory, ".env");
  await writeFile(envPath, "POSTGRES_PASSWORD=abc123\nCORECRM_PORT=4321\n");
  await setupLocal(directory);
  assert.match(
    await readFile(envPath, "utf8"),
    /^APP_ORIGIN=http:\/\/localhost:4321$/m,
  );
});

test("uses shell port precedence and canonical default-port origins", async (t) => {
  for (const [shellPort, expected] of [
    ["4322", "http://localhost:4322"],
    ["80", "http://localhost"],
  ]) {
    const directory = await temporaryDirectory(t);
    const envPath = join(directory, ".env");
    await writeFile(envPath, "POSTGRES_PASSWORD=abc123\nCORECRM_PORT=4321\n");
    const result = spawnSync(process.execPath, [cli], {
      cwd: directory,
      encoding: "utf8",
      env: { ...process.env, CORECRM_PORT: shellPort },
    });
    assert.equal(result.status, 0);
    assert.ok(
      (await readFile(envPath, "utf8")).includes(`APP_ORIGIN=${expected}\n`),
    );
  }
});
