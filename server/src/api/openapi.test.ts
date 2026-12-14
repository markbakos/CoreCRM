import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import "./routes.js";
import { buildOpenApi, renderDocs } from "./openapi.js";

const snapshotPath = new URL("../../openapi.snapshot.json", import.meta.url);

describe("public API description", () => {
  it("matches the committed snapshot, so a change to the contract is a deliberate one", () => {
    const current = `${JSON.stringify(buildOpenApi(), null, 2)}\n`;
    // Regenerate on purpose with: npm run api:snapshot
    if (process.env.UPDATE_API_SNAPSHOT === "1")
      writeFileSync(snapshotPath, current);
    expect(current).toBe(readFileSync(snapshotPath, "utf8"));
  });

  it("describes every path parameter and has unique operation ids", () => {
    const spec = buildOpenApi();
    const ids = new Set<string>();
    for (const [path, methods] of Object.entries(spec.paths))
      for (const operation of Object.values(methods) as {
        operationId: string;
        parameters: { name: string; in: string }[];
      }[]) {
        expect(ids.has(operation.operationId)).toBe(false);
        ids.add(operation.operationId);
        for (const [, name] of path.matchAll(/\{(\w+)\}/g))
          expect(
            operation.parameters.some(
              (p) => p.in === "path" && p.name === name,
            ),
          ).toBe(true);
      }
    expect(ids.size).toBeGreaterThan(35);
  });

  it("renders a page that loads nothing from elsewhere", () => {
    const html = renderDocs("https://crm.example.com");
    expect(html).toContain("/api/v1/workspaces/WORKSPACE_ID/companies");
    expect(html).not.toMatch(/<script|https?:\/\/(?!crm\.example\.com)/);
  });
});
