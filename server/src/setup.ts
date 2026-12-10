import { randomUUID, timingSafeEqual } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import { currencyCode } from "./currency.js";
import { guarded, throttle } from "./database-guards.js";
import { ApiError } from "./http-errors.js";
import { pipelineTemplateIds, pipelineTemplates } from "./pipeline-defaults.js";

const setupSchema = z.strictObject({
  workspace: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(100),
  email: z.email().trim().toLowerCase().max(254),
  password: z.string().min(12).max(128),
  currency: currencyCode,
  template: z.enum(pipelineTemplateIds),
  // Where the people are; "today" for due dates follows it. Ignored if unknown.
  timeZone: z.string().max(64).optional(),
  setupCode: z.string().max(200).optional(),
});

function sameSecret(given: string | undefined, expected: string) {
  const a = Buffer.from(given ?? "");
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Browser first-run setup. It can only ever run on an empty database: the
// database function refuses once any account or workspace exists.
export function registerSetupRoutes(
  app: FastifyInstance,
  pool: Pool,
  setupCode: string | undefined,
) {
  app.get("/api/setup/status", async (_request, reply) => {
    reply.header("cache-control", "no-store");
    const result = await pool.query<{ open: boolean }>(
      `select not exists (select 1 from public.auth_users)
          and not exists (select 1 from public.workspaces) as open`,
    );
    return {
      needsSetup: result.rows[0]?.open === true,
      requiresSetupCode: setupCode !== undefined,
    };
  });

  app.post("/api/setup", async (request, reply) => {
    await throttle(pool, `setup:${request.ip}`, 60_000, 10);
    const input = setupSchema.parse(request.body);
    if (setupCode !== undefined && !sameSecret(input.setupCode, setupCode))
      throw new ApiError(
        403,
        "SETUP_CODE",
        "The setup code is not correct. It is shown where you started the server.",
      );
    const passwordHash = await hashPassword(input.password);
    const template = pipelineTemplates[input.template];
    const workspaceId = await guarded(async () => {
      const result = await pool.query<{ id: string }>(
        "select public.setup_first_owner($1, $2, $3, $4, $5, $6, $7, $8::jsonb) as id",
        [
          randomUUID(),
          input.name,
          input.email,
          passwordHash,
          input.workspace,
          input.currency,
          template.name,
          JSON.stringify(template.stages),
        ],
      );
      const id = result.rows[0]?.id;
      if (id && input.timeZone)
        await pool.query(
          `update public.workspaces set time_zone = $2
           where id = $1 and exists (select 1 from pg_catalog.pg_timezone_names where name = $2)`,
          [id, input.timeZone],
        );
      return id;
    });
    return reply.code(201).send({ workspaceId });
  });
}
