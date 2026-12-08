import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export async function setupLocal(directory) {
  try {
    await writeFile(
      resolve(directory, ".env"),
      `POSTGRES_PASSWORD=${randomBytes(32).toString("hex")}\n`,
      {
        flag: "wx",
        mode: 0o600,
      },
    );
    return "created";
  } catch (error) {
    if (error.code === "EEXIST") return "existing";
    throw error;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const status = await setupLocal(process.cwd());
  console.log(
    status === "created"
      ? "Created .env."
      : ".env already exists; left unchanged.",
  );
  console.log("Next: docker compose up --build -d --wait");
}
