import { describe, expect, it } from "vitest";
import { Pool } from "pg";
import { createAuth } from "./src/auth.js";
import { ownerInputSchema } from "./src/provision-owner.js";

describe("authentication configuration", () => {
  it("rejects insecure nonlocal origins, paths and short secrets", async () => {
    const pool = new Pool();
    try {
      const secret = "test-configuration-secret-at-least-32-characters";
      for (const origin of [
        "http://crm.example",
        "https://crm.example/login",
        "https://crm.example/",
        "file:///tmp/crm",
      ]) {
        expect(() => createAuth({ pool, origin, secret })).toThrow();
      }
      expect(() =>
        createAuth({ pool, origin: "http://localhost:3000", secret: "short" }),
      ).toThrow();
      const auth = createAuth({ pool, origin: "https://crm.example", secret });
      expect(auth.options.emailAndPassword?.disableSignUp).toBe(true);
      expect(auth.options.session?.cookieCache?.enabled).toBe(false);
      expect(auth.options.rateLimit?.storage).toBe("database");
    } finally {
      await pool.end();
    }
  });
  it("validates installer input before writing credentials", () => {
    const input = {
      workspace: "CRM",
      name: "Owner",
      email: "OWNER@example.test",
      password: "a long test password",
    };
    expect(ownerInputSchema.parse(input).email).toBe("owner@example.test");
    expect(
      ownerInputSchema.safeParse({ ...input, password: "short" }).success,
    ).toBe(false);
    expect(
      ownerInputSchema.safeParse({ ...input, role: "owner" }).success,
    ).toBe(false);
  });
});
