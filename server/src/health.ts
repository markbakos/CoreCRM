import type { FastifyInstance } from "fastify";
import type { MailOptions } from "./mail.js";
import { requireAdmin, type WorkspaceAccess } from "./roles.js";

/** One page of facts an owner or admin needs to see whether the background work is healthy. */
export function registerHealthRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
  mail: MailOptions | undefined,
) {
  app.get<{ Params: { workspaceId: string } }>(
    "/api/workspaces/:workspaceId/health",
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        requireAdmin(member);
        const workspaceId = request.params.workspaceId;
        const one = async <T>(sql: string, params: unknown[] = [workspaceId]) =>
          (await client.query<T & Record<string, unknown>>(sql, params))
            .rows[0]!;

        const version = await one<{ version: number }>(
          "select version from public.schema_version",
          [],
        );
        const jobs = await one<{
          queued: number;
          running: number;
          failed: number;
          overdue_seconds: number | null;
        }>(
          `select count(*) filter (where status = 'queued')::int as queued,
                  count(*) filter (where status = 'running')::int as running,
                  count(*) filter (where status = 'failed')::int as failed,
                  extract(epoch from (statement_timestamp() - min(run_at) filter (where status = 'queued' and run_at < statement_timestamp())))::int as overdue_seconds
           from public.jobs where workspace_id = $1`,
        );
        const failures = await client.query(
          `select kind, last_error as "lastError", finished_at as "finishedAt" from public.jobs
           where workspace_id = $1 and status = 'failed' order by finished_at desc nulls last limit 5`,
          [workspaceId],
        );
        const saved = await one<{ n: number }>(
          "select count(*)::int as n from public.mail_settings where workspace_id = $1",
        );
        const sent = await one<{
          sent: number;
          failed: number;
          last_error: string | null;
        }>(
          `select count(*) filter (where status = 'sent')::int as sent,
                  count(*) filter (where status = 'failed')::int as failed,
                  (array_agg(error order by created_at desc) filter (where status = 'failed'))[1] as last_error
           from public.mail_log where workspace_id = $1 and created_at > statement_timestamp() - interval '24 hours'`,
        );
        const devices = await one<{ n: number }>(
          `select count(*)::int as n from public.push_subscriptions p
           where exists (select 1 from public.workspace_members m where m.workspace_id = $1 and m.user_id = p.user_id)`,
        );
        const imports = await one<{ n: number }>(
          "select count(*)::int as n from public.import_runs where workspace_id = $1 and status in ('uploading', 'queued', 'running')",
        );
        const data = (
          await client.query<{ ran_at: Date; result: unknown }>(
            "select ran_at, result from public.health_reports where workspace_id = $1 and kind = 'consistency'",
            [workspaceId],
          )
        ).rows[0];
        return {
          schemaVersion: version.version,
          jobs: {
            queued: jobs.queued,
            running: jobs.running,
            failed: jobs.failed,
            // How long the oldest waiting job is past its time: large means the worker is not running.
            overdueSeconds: jobs.overdue_seconds,
            recentFailures: failures.rows,
          },
          mail: {
            configured: saved.n > 0 || mail?.server != null,
            sentLast24h: sent.sent,
            failedLast24h: sent.failed,
            lastError: sent.last_error,
          },
          push: { devices: devices.n },
          imports: { active: imports.n },
          dataCheck: data
            ? { ranAt: data.ran_at, ...(data.result as object) }
            : null,
        };
      }),
  );
}
