import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildServer, MissingStaticIndexError } from "./src/server.js";

const apps: FastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

async function makeApp(
  checkDatabase: () => Promise<void> = async () => undefined,
) {
  const app = await buildServer({ checkDatabase });
  apps.push(app);
  return app;
}

describe("health routes", () => {
  it("reports liveness with caching disabled", async () => {
    const app = await makeApp();
    const response = await app.inject("/api/health/live");

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("reports database readiness", async () => {
    const app = await makeApp();
    const response = await app.inject("/api/health/ready");

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ready", database: "connected" });
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("hides database errors when readiness fails", async () => {
    const app = await makeApp(async () => {
      throw new Error("postgres://user:password@private-host/crm");
    });
    const response = await app.inject("/api/health/ready");

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      status: "unavailable",
      database: "unavailable",
    });
    expect(response.body).not.toContain("password");
    expect(response.body).not.toContain("private-host");
  });

  it("returns JSON 404 for unknown API routes", async () => {
    const app = await makeApp();
    const response = await app.inject("/api/missing");

    expect(response.statusCode).toBe(404);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(response.json()).toEqual({
      statusCode: 404,
      error: "Not Found",
      message: "Route not found",
    });
  });

  it("serves static files without falling back for missing assets", async () => {
    const root = await mkdtemp(join(tmpdir(), "corecrm-server-"));
    try {
      await writeFile(join(root, "index.html"), "<main>CoreCRM</main>");
      const app = await buildServer({
        checkDatabase: async () => undefined,
        staticRoot: root,
      });
      apps.push(app);

      const page = await app.inject("/");
      const missingAsset = await app.inject("/assets/missing.js");

      expect(page.statusCode).toBe(200);
      expect(page.body).toContain("<main>CoreCRM</main>");
      expect(missingAsset.statusCode).toBe(404);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("rejects a static root without a readable index.html", async () => {
    const root = await mkdtemp(join(tmpdir(), "corecrm-server-"));
    try {
      await expect(
        buildServer({
          checkDatabase: async () => undefined,
          staticRoot: root,
        }),
      ).rejects.toBeInstanceOf(MissingStaticIndexError);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
