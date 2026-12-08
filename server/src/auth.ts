import { betterAuth } from "better-auth";
import type { Pool } from "pg";

export interface AuthConfig {
  pool: Pool;
  origin: string;
  secret: string;
}

export function createAuth({ pool, origin, secret }: AuthConfig) {
  const url = new URL(origin);
  if (url.origin !== origin || !["http:", "https:"].includes(url.protocol)) {
    throw new Error("APP_ORIGIN must be an HTTP origin without a path.");
  }
  if (
    url.protocol !== "https:" &&
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  ) {
    throw new Error("APP_ORIGIN requires HTTPS outside localhost.");
  }
  if (secret.length < 32)
    throw new Error("AUTH_SECRET must have at least 32 characters.");

  return betterAuth({
    appName: "CoreCRM",
    baseURL: origin,
    secret,
    database: pool,
    trustedOrigins: [origin],
    logger: { disabled: true },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    user: { modelName: "auth_users" },
    session: {
      modelName: "auth_sessions",
      expiresIn: 60 * 60 * 24 * 7,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
    },
    account: { modelName: "auth_accounts", accountLinking: { enabled: false } },
    verification: { modelName: "auth_verifications" },
    rateLimit: {
      enabled: true,
      storage: "database",
      modelName: "auth_rate_limits",
      window: 60,
      max: 60,
      customRules: { "/sign-in/email": { window: 60, max: 5 } },
    },
    advanced: {
      disableOriginCheck: false,
      disableCSRFCheck: false,
      useSecureCookies: url.protocol === "https:",
      // Do not trust proxy-provided IPs unless a deployment explicitly configures them.
      ipAddress: { ipAddressHeaders: ["x-corecrm-client-ip"] },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
