import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  explainMailError,
  readServerMail,
} from "./mail.js";

describe("readServerMail", () => {
  it("is off without SMTP_URL", () => {
    expect(readServerMail({})).toBeNull();
    expect(readServerMail({ SMTP_URL: "  " })).toBeNull();
  });

  it("reads a plain smtp URL as STARTTLS on 587 and smtps as TLS on 465", () => {
    const a = readServerMail({
      SMTP_URL: "smtp://me%40x.com:p%40ss@mail.example.com",
      MAIL_FROM: "crm@example.com",
    })!;
    expect(a).toMatchObject({
      host: "mail.example.com",
      port: 587,
      security: "starttls",
      username: "me@x.com",
      password: "p@ss",
      fromAddress: "crm@example.com",
      fromName: null,
    });
    const b = readServerMail({
      SMTP_URL: "smtps://mail.example.com",
      MAIL_FROM: '"CoreCRM" <crm@example.com>',
    })!;
    expect(b).toMatchObject({
      port: 465,
      security: "tls",
      username: null,
      password: null,
      fromName: "CoreCRM",
      fromAddress: "crm@example.com",
    });
    expect(
      readServerMail({
        SMTP_URL: "smtp://relay.local:25",
        MAIL_FROM: "a@b.co",
      })!.security,
    ).toBe("none");
  });

  it("explains what to fix", () => {
    expect(() =>
      readServerMail({ SMTP_URL: "mail.example.com", MAIL_FROM: "a@b.co" }),
    ).toThrow(/smtp:\/\/user/);
    expect(() =>
      readServerMail({ SMTP_URL: "http://x", MAIL_FROM: "a@b.co" }),
    ).toThrow(/smtp:\/\/ or smtps:\/\//);
    expect(() => readServerMail({ SMTP_URL: "smtp://x" })).toThrow(/MAIL_FROM/);
  });
});

describe("saved passwords", () => {
  it("round-trip with the right secret and fail with another", () => {
    const sealed = encryptSecret("hunter2", "secret-a");
    expect(sealed.includes(Buffer.from("hunter2"))).toBe(false);
    expect(decryptSecret(sealed, "secret-a")).toBe("hunter2");
    expect(() => decryptSecret(sealed, "secret-b")).toThrow();
    expect(encryptSecret("hunter2", "secret-a").equals(sealed)).toBe(false);
  });
});

describe("explainMailError", () => {
  it("turns SMTP failures into advice without leaking details", () => {
    const cfg = { host: "smtp.example.com", port: 587 };
    expect(
      explainMailError({ code: "EAUTH", message: "535 secret detail" }, cfg),
    ).toMatch(/username or password/);
    expect(explainMailError({ code: "ECONNREFUSED" }, cfg)).toContain(
      "smtp.example.com:587",
    );
    expect(explainMailError({ code: "ENOTFOUND" }, cfg)).toContain(
      "smtp.example.com",
    );
    expect(explainMailError(new Error("password=abc"), cfg)).not.toContain(
      "abc",
    );
  });
});
