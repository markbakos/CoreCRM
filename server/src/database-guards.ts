import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { ApiError } from "./http-errors.js";

// The database functions signal rule violations with stable message codes.
const databaseErrors: Record<string, [number, string, string]> = {
  invitation_invalid: [
    404,
    "INVITATION_INVALID",
    "This invitation is no longer valid. Ask for a new one.",
  ],
  invitation_email_mismatch: [
    403,
    "INVITATION_EMAIL",
    "Sign in with the email address this invitation was sent to.",
  ],
  reset_invalid: [
    400,
    "RESET_INVALID",
    "This reset link is no longer valid. Ask for a new one.",
  ],
  account_exists: [
    409,
    "ACCOUNT_EXISTS",
    "An account already exists for this email. Sign in to accept the invitation.",
  ],
  already_member: [409, "CONFLICT", "You already belong to this workspace."],
  forbidden: [
    403,
    "FORBIDDEN",
    "You do not have permission to make this change.",
  ],
  not_found: [404, "NOT_FOUND", "Member not found."],
  invalid_change: [400, "VALIDATION", "That change is not allowed."],
  invalid_reassign: [
    400,
    "VALIDATION",
    "Choose another workspace member to take over the deals.",
  ],
  setup_closed: [
    409,
    "SETUP_CLOSED",
    "This installation is already set up. Sign in instead.",
  ],
  owner_cannot_leave: [
    409,
    "CONFLICT",
    "The owner cannot be removed. Transfer ownership first.",
  ],
};

export async function guarded<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    const known =
      typeof error === "object" && error !== null && "code" in error
        ? error.code === "P0001" && "message" in error
          ? databaseErrors[String(error.message)]
          : undefined
        : undefined;
    if (known) throw new ApiError(...known);
    throw error;
  }
}

export async function throttle(
  pool: Pool,
  key: string,
  windowMs: number,
  max: number,
) {
  const now = Date.now();
  const result = await pool.query<{ count: number }>(
    `insert into public.auth_rate_limits (id, key, count, "lastRequest")
     values ($1, $2, 1, $3)
     on conflict (key) do update set
       count = case when public.auth_rate_limits."lastRequest" < $3 - $4 then 1
                    else public.auth_rate_limits.count + 1 end,
       "lastRequest" = $3
     returning count`,
    [randomUUID(), key, now, windowMs],
  );
  if ((result.rows[0]?.count ?? 0) > max)
    throw new ApiError(
      429,
      "RATE_LIMITED",
      "Too many attempts. Wait a minute before trying again.",
    );
}
