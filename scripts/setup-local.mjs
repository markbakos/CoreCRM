import { randomBytes } from "node:crypto";
import { open } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export async function setupLocal(directory) {
  const path = resolve(directory, ".env");
  let file;
  let status = "existing";
  try {
    file = await open(path, "wx+", 0o600);
    status = "created";
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    file = await open(path, "r+");
  }

  try {
    await file.chmod(0o600);
    const contents = await file.readFile("utf8");
    const entries = new Map();
    for (const line of contents.split(/\r?\n/)) {
      if (/^\s*(?:#|$)/.test(line)) continue;
      const match = line.match(
        /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/,
      );
      if (!match || entries.has(match[1]))
        throw new Error("Invalid .env file.");
      entries.set(match[1], match[2]);
    }
    for (const key of [
      "POSTGRES_PASSWORD",
      "APP_DATABASE_PASSWORD",
      "AUTH_SECRET",
      "APP_ORIGIN",
    ]) {
      if (entries.has(key) && !entries.get(key))
        throw new Error("Invalid .env file.");
    }
    for (const key of ["POSTGRES_PASSWORD", "APP_DATABASE_PASSWORD"]) {
      if (entries.has(key) && !/^[0-9a-fA-F]+$/.test(entries.get(key)))
        throw new Error("Invalid .env file.");
    }
    const additions = [];
    for (const key of [
      "POSTGRES_PASSWORD",
      "APP_DATABASE_PASSWORD",
      "AUTH_SECRET",
    ]) {
      if (!entries.has(key))
        additions.push(`${key}=${randomBytes(32).toString("hex")}`);
    }
    if (!entries.has("APP_ORIGIN")) {
      const port =
        process.env.CORECRM_PORT ?? entries.get("CORECRM_PORT") ?? "3000";
      if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)
        throw new Error("Invalid local port.");
      additions.push(
        `APP_ORIGIN=${new URL(`http://localhost:${port}`).origin}`,
      );
    }
    if (additions.length) {
      const prefix = contents && !contents.endsWith("\n") ? "\n" : "";
      await file.writeFile(`${prefix}${additions.join("\n")}\n`);
    }
    return status;
  } finally {
    await file.close();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const status = await setupLocal(process.cwd());
    console.log(
      status === "created"
        ? "Created .env."
        : "Checked .env and added missing values.",
    );
    console.log("Next: docker compose up --build -d --wait");
  } catch {
    console.error(
      "Unable to update .env. Check its format, duplicate keys, and file permissions.",
    );
    process.exitCode = 1;
  }
}
