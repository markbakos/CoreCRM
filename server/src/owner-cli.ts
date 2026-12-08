import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { Pool } from "pg";
import { provisionOwner, recoverAccount } from "./provision-owner.js";

const isRecovery = process.argv.includes("--recover");
if (isRecovery)
  console.error(
    "Recovery requires all application instances to be stopped first. Follow the offline recovery procedure.",
  );

async function readOwner(): Promise<unknown> {
  if (!process.stdin.isTTY) {
    let text = "";
    for await (const chunk of process.stdin) {
      text += String(chunk);
      if (text.length > 4096) throw new Error();
    }
    return JSON.parse(text);
  }
  let hidden = false;
  const output = new Writable({
    write(chunk, _encoding, callback) {
      if (!hidden) process.stdout.write(chunk);
      callback();
    },
  });
  const reader = createInterface({
    input: process.stdin,
    output,
    terminal: true,
  });
  try {
    const workspace = isRecovery
      ? undefined
      : await reader.question("Workspace name: ");
    const name = isRecovery ? undefined : await reader.question("Owner name: ");
    const email = await reader.question("Owner email: ");
    process.stdout.write("Owner password (12–128 characters, hidden): ");
    hidden = true;
    const password = await reader.question("");
    process.stdout.write("\n");
    return isRecovery
      ? { email, password }
      : { workspace, name, email, password };
  } finally {
    reader.close();
  }
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
  connectionTimeoutMillis: 5000,
});
try {
  if (!process.env.DATABASE_URL) throw new Error();
  const input = await readOwner();
  if (isRecovery) {
    await recoverAccount(pool, input);
    console.log("Password replaced and existing sessions revoked.");
  } else {
    const status = await provisionOwner(pool, input);
    console.log(
      status === "created"
        ? "Owner and workspace created."
        : "Installation already initialized; no changes made.",
    );
  }
} catch {
  console.error(
    "Owner setup failed. Check the database and provide a workspace/name, valid email and 12–128 character password. No credentials were printed.",
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
