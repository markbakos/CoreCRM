import { createHash, randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import { guarded, throttle } from "./database-guards.js";
import { queueMailForUser, type MailOptions } from "./mail.js";
import { renderMail } from "./mail-templates.js";

const lifetimeMs = 60 * 60 * 1000;
const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/**
 * Forgotten passwords, when email is set up. Asking always gets the same answer, so it never shows
 * whether an address has an account. Without email, the host-only owner command still resets a password.
 */
export function registerPasswordResetRoutes(
  app: FastifyInstance,
  pool: Pool,
  origin: string,
  mail: Pick<MailOptions, "server">,
) {
  const limit = (request: FastifyRequest, scope: string, max: number) =>
    throttle(pool, `reset:${scope}:${request.ip}`, 10 * 60_000, max);

  app.post("/api/password-reset/request", async (request, reply) => {
    await limit(request, "request", 5);
    const { email } = z
      .strictObject({ email: z.email().trim().toLowerCase().max(254) })
      .parse(request.body);
    // Also cap how often one address can be mailed, whoever asks.
    await throttle(pool, `reset:mail:${hashToken(email)}`, 60 * 60_000, 3);
    const user = (
      await pool.query<{ id: string }>(
        `select id from public.auth_users where lower(email) = $1`,
        [email],
      )
    ).rows[0];
    if (user) {
      const token = randomBytes(32).toString("base64url");
      await pool.query(
        "insert into public.password_resets (token_hash, user_id, expires_at) values ($1, $2, $3)",
        [hashToken(token), user.id, new Date(Date.now() + lifetimeMs)],
      );
      const queued = await queueMailForUser(
        pool,
        user.id,
        "password-reset",
        {
          to: email,
          subject: "Reset your CoreCRM password",
          ...renderMail({
            heading: "Reset your password",
            paragraphs: [
              "Someone asked to reset the password for this CoreCRM account. The link works once and expires in an hour.",
            ],
            // The token sits in the fragment, so it never reaches a server log.
            button: {
              label: "Choose a new password",
              url: `${origin}/#reset=${token}`,
            },
            footer:
              "If it was not you, ignore this email; your password has not changed.",
          }),
        },
        mail,
      );
      if (!queued)
        await pool.query(
          "delete from public.password_resets where token_hash = $1",
          [hashToken(token)],
        );
    }
    return reply.code(204).send();
  });

  app.post("/api/password-reset/complete", async (request, reply) => {
    await limit(request, "complete", 10);
    const input = z
      .strictObject({
        token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
        password: z.string().min(12).max(128),
      })
      .parse(request.body);
    const passwordHash = await hashPassword(input.password);
    await guarded(() =>
      pool.query("select public.reset_password($1, $2)", [
        hashToken(input.token),
        passwordHash,
      ]),
    );
    return reply.code(204).send();
  });
}
