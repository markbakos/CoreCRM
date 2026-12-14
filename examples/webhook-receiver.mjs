// Checks a CoreCRM webhook before trusting it. Use the raw request body, exactly as received.
import { createHmac, timingSafeEqual } from "node:crypto";

/** True when `header` (the CoreCRM-Signature value) matches `rawBody` under `secret` and is recent. */
export function verifyWebhook(
  rawBody,
  header,
  secret,
  { toleranceSeconds = 300, now = Date.now() } = {},
) {
  const parts = Object.fromEntries(
    String(header ?? "")
      .split(",")
      .map((part) => part.split("=")),
  );
  const t = Number(parts.t);
  if (
    !Number.isInteger(t) ||
    Math.abs(now / 1000 - t) > toleranceSeconds ||
    !parts.v1
  )
    return false;
  const expected = createHmac("sha256", secret)
    .update(`${t}.${rawBody}`)
    .digest();
  const given = Buffer.from(parts.v1, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
