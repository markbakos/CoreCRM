import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { ApiError } from "./http-errors.js";
import { requireAdmin, type WorkspaceAccess } from "./roles.js";

type Db = Pick<Pool, "query"> | Pick<PoolClient, "query">;

export type Job = {
  id: string;
  kind: string;
  workspaceId: string | null;
  payload: Record<string, unknown>;
  /** 1 on the first run. */
  attempt: number;
  maxAttempts: number;
};

/**
 * Handlers run at least once, so they must be safe to repeat. A handler that finds the work
 * already done (or no longer wanted) should simply return.
 */
export type JobHandler = (job: Job) => Promise<void>;

export type Enqueue = {
  kind: string;
  workspaceId?: string | null;
  payload?: Record<string, unknown>;
  runAt?: Date;
  /** A job with the same key is never queued twice, even after it finished. */
  dedupeKey?: string;
  maxAttempts?: number;
};

/** Adds a job and returns its id, or null when the dedupe key is already taken. Pass a transaction client to enqueue together with the change that needs it. */
export async function enqueueJob(db: Db, job: Enqueue) {
  const result = await db.query<{ id: string }>(
    `insert into public.jobs (workspace_id, kind, payload, run_at, dedupe_key, max_attempts)
     values ($1, $2, $3, coalesce($4, statement_timestamp()), $5, $6)
     on conflict (dedupe_key) where dedupe_key is not null do nothing
     returning id`,
    [
      job.workspaceId ?? null,
      job.kind,
      JSON.stringify(job.payload ?? {}),
      job.runAt ?? null,
      job.dedupeKey ?? null,
      job.maxAttempts ?? 5,
    ],
  );
  return result.rows[0]?.id ?? null;
}

const retryDelaySeconds = (attempt: number) =>
  Math.min(3600, 30 * 2 ** (attempt - 1));
const keepFinishedDays = 14;

type WorkerOptions = {
  pool: Pool;
  handlers: Record<string, JobHandler>;
  /** Jobs queued on a fixed rhythm, such as a nightly check. Several servers never queue the same slot twice. */
  schedules?: { kind: string; everyMs: number }[];
  pollMs?: number;
  /** How long a job may run before another worker may take it over. */
  leaseMs?: number;
};

/** Works through queued jobs in order. Several workers can run at once: each job is claimed by one. */
export function createJobWorker({
  pool,
  handlers,
  schedules = [],
  pollMs = 2000,
  leaseMs = 120_000,
}: WorkerOptions) {
  let timer: NodeJS.Timeout | undefined;
  let stopped = true;
  let active: Promise<void> = Promise.resolve();
  let lastCleanup = 0;
  const lastSlot = new Map<string, number>();

  async function claim() {
    // A job left running by a worker that stopped has used an attempt; give up when none are left.
    await pool.query(
      `update public.jobs set status = 'failed', locked_until = null, finished_at = statement_timestamp(),
         last_error = 'The server stopped while this was running.'
       where status = 'running' and locked_until < statement_timestamp() and attempts >= max_attempts`,
    );
    const result = await pool.query<{
      id: string;
      kind: string;
      workspace_id: string | null;
      payload: Record<string, unknown>;
      attempts: number;
      max_attempts: number;
    }>(
      `update public.jobs set status = 'running', attempts = attempts + 1,
         locked_until = statement_timestamp() + $1 * interval '1 millisecond'
       where id = (
         select id from public.jobs
         where (status = 'queued' and run_at <= statement_timestamp())
            or (status = 'running' and locked_until < statement_timestamp())
         order by run_at, created_at limit 1 for update skip locked)
       returning id, kind, workspace_id, payload, attempts, max_attempts`,
      [leaseMs],
    );
    return result.rows[0];
  }

  async function runNext() {
    const row = await claim();
    if (!row) return false;
    try {
      const handler = handlers[row.kind];
      if (!handler) throw new Error(`No handler for ${row.kind} jobs.`);
      await handler({
        id: row.id,
        kind: row.kind,
        workspaceId: row.workspace_id,
        payload: row.payload,
        attempt: row.attempts,
        maxAttempts: row.max_attempts,
      });
      await pool.query(
        `update public.jobs set status = 'done', locked_until = null, last_error = null,
           finished_at = statement_timestamp() where id = $1 and status = 'running'`,
        [row.id],
      );
    } catch (error) {
      const message = (
        error instanceof Error ? error.message : "The job failed."
      ).slice(0, 500);
      const final = row.attempts >= row.max_attempts;
      await pool.query(
        `update public.jobs set locked_until = null, last_error = $2,
           status = case when $3 then 'failed' else 'queued' end,
           finished_at = case when $3 then statement_timestamp() end,
           run_at = case when $3 then run_at else statement_timestamp() + $4 * interval '1 second' end
         where id = $1 and status = 'running'`,
        [row.id, message, final, retryDelaySeconds(row.attempts)],
      );
    }
    return true;
  }

  async function queueSchedules() {
    for (const { kind, everyMs } of schedules) {
      const slot = Math.floor(Date.now() / everyMs);
      if (lastSlot.get(kind) === slot) continue;
      await enqueueJob(pool, {
        kind,
        dedupeKey: `schedule:${kind}:${slot}`,
        runAt: new Date(slot * everyMs),
        maxAttempts: 3,
      });
      lastSlot.set(kind, slot);
    }
  }

  async function cleanUp() {
    if (Date.now() - lastCleanup < 3_600_000) return;
    lastCleanup = Date.now();
    await pool.query(
      `delete from public.jobs where status in ('done', 'cancelled')
         and finished_at < statement_timestamp() - $1 * interval '1 day'`,
      [keepFinishedDays],
    );
  }

  /** Queues what is scheduled, then runs every job that is due. Exposed so tests and the poll loop share one path. */
  async function tick() {
    await queueSchedules();
    while (!stopped && (await runNext()));
    await cleanUp();
  }

  function schedule() {
    if (stopped) return;
    timer = setTimeout(() => {
      active = tick()
        .catch(() =>
          console.error("The job worker could not reach the database."),
        )
        .finally(schedule);
    }, pollMs);
    timer.unref();
  }

  return {
    tick: async () => {
      const wasStopped = stopped;
      stopped = false;
      try {
        await tick();
      } finally {
        stopped = wasStopped;
      }
    },
    start() {
      if (!stopped) return;
      stopped = false;
      schedule();
    },
    /** Stops claiming new jobs and waits for the one in progress. */
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await active;
    },
  };
}

const jobSelect = `id, kind, status, attempts, max_attempts as "maxAttempts", run_at as "runAt",
  last_error as "lastError", created_at as "createdAt", finished_at as "finishedAt"`;
const idParams = z.object({ workspaceId: z.uuid(), jobId: z.uuid() });
const listQuery = z.object({
  status: z
    .enum(["queued", "running", "done", "failed", "cancelled"])
    .optional(),
});

/** Owners and admins can see their workspace's jobs and retry or cancel them. A job's payload is never returned. */
export function registerJobRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const base = "/api/workspaces/:workspaceId/jobs";
  type P = { workspaceId: string };

  app.get<{ Params: P; Querystring: { status?: string } }>(
    base,
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        requireAdmin(member);
        const { status } = listQuery.parse(request.query);
        const result = await client.query(
          `select ${jobSelect} from public.jobs
           where workspace_id = $1 and ($2::text is null or status = $2)
           order by created_at desc, id limit 100`,
          [request.params.workspaceId, status ?? null],
        );
        return { items: result.rows };
      }),
  );

  // Failed or cancelled work goes back in the queue with fresh attempts.
  app.post<{ Params: P & { jobId: string } }>(
    `${base}/:jobId/retry`,
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        requireAdmin(member);
        const { workspaceId, jobId } = idParams.parse(request.params);
        const result = await client.query(
          `update public.jobs set status = 'queued', attempts = 0, run_at = statement_timestamp(),
             last_error = null, finished_at = null
           where id = $1 and workspace_id = $2 and status in ('failed', 'cancelled')
           returning ${jobSelect}`,
          [jobId, workspaceId],
        );
        if (result.rows[0]) return result.rows[0];
        return notChangeable(
          client,
          workspaceId,
          jobId,
          "Only failed or cancelled jobs can be retried.",
        );
      }),
  );

  // Only work that has not started can be cancelled.
  app.post<{ Params: P & { jobId: string } }>(
    `${base}/:jobId/cancel`,
    async (request) =>
      access(request, request.params.workspaceId, async (client, member) => {
        requireAdmin(member);
        const { workspaceId, jobId } = idParams.parse(request.params);
        const result = await client.query(
          `update public.jobs set status = 'cancelled', finished_at = statement_timestamp()
           where id = $1 and workspace_id = $2 and status = 'queued'
           returning ${jobSelect}`,
          [jobId, workspaceId],
        );
        if (result.rows[0]) return result.rows[0];
        return notChangeable(
          client,
          workspaceId,
          jobId,
          "Only queued jobs can be cancelled.",
        );
      }),
  );
}

async function notChangeable(
  client: PoolClient,
  workspaceId: string,
  jobId: string,
  message: string,
): Promise<never> {
  const exists = await client.query(
    "select 1 from public.jobs where id = $1 and workspace_id = $2",
    [jobId, workspaceId],
  );
  throw exists.rowCount
    ? new ApiError(409, "CONFLICT", message)
    : new ApiError(404, "NOT_FOUND", "Job not found.");
}
