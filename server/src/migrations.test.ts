import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  baselineVersion,
  latestVersion,
  parseMigrations,
  pendingMigrations,
} from "./migrations.js";

const folder = new URL("../migrations/", import.meta.url);

describe("migrations", () => {
  it("orders files, ignores other files and applies only newer versions", () => {
    const all = parseMigrations({
      "0003-b.sql": "b",
      "README.md": "x",
      "0002-a.sql": "a",
    });
    expect(all.map((migration) => migration.version)).toEqual([2, 3]);
    expect(pendingMigrations(all, 2).map((migration) => migration.sql)).toEqual(
      ["b"],
    );
    expect(latestVersion(all)).toBe(3);
    expect(latestVersion([])).toBe(baselineVersion);
  });

  it("rejects gaps and duplicates", () => {
    expect(() => parseMigrations({ "0003-x.sql": "" })).toThrow();
    expect(() =>
      parseMigrations({ "0002-a.sql": "", "0002-b.sql": "" }),
    ).toThrow();
  });

  it("keeps schema.sql at the latest migration's version", () => {
    const files = Object.fromEntries(
      readdirSync(folder).map((name) => [
        name,
        readFileSync(new URL(name, folder), "utf8"),
      ]),
    );
    const schema = readFileSync(
      new URL("../schema.sql", import.meta.url),
      "utf8",
    );
    const recorded =
      /insert into public\.schema_version \(version\) values \((\d+)\)/.exec(
        schema,
      );
    expect(Number(recorded?.[1])).toBe(latestVersion(parseMigrations(files)));
  });
});
