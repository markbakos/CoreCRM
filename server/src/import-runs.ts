import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import {
  companyRow,
  contactRow,
  importCompanies,
  importContacts,
} from "./imports.js";
import { ApiError } from "./http-errors.js";
import { enqueueJob, type JobHandler } from "./jobs.js";
import type { WorkspaceAccess } from "./roles.js";

// Imports too big for one request: the file is sent in parts, then worked through in the background,
// one part per transaction. A part that did not finish is simply done again, so a stopped server resumes.
export const maxRunRows = 100_000;
const maxPartRows = 2000;
const maxProblems = 500;
const bodyLimit = 16 * 1024 * 1024;

const startBody = z.strictObject({
  kind: z.enum(["companies", "contacts"]),
  duplicates: z.enum(["skip", "import"]),
  mode: z.enum(["create", "update", "upsert"]).default("create"),
});
const partBody = z.strictObject({
  rows: z.array(z.unknown()).min(1).max(maxPartRows),
});

const runSelect = `id, kind, status, parts_total as "partsTotal", parts_done as "partsDone",
  rows_total as "rowsTotal", rows_done as "rowsDone", created, updated, duplicate, invalid, missing,
  companies_created as "companiesCreated", problems, error, created_at as "createdAt", finished_at as "finishedAt"`;

export function registerImportRunRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  const base = "/api/workspaces/:workspaceId/import-runs";
  type P = { Params: { workspaceId: string; runId: string } };

  /** Finds a run the person may use: their own, or any for an admin. */
  const own = async (
    client: import("pg").PoolClient,
    member: { userId: string; role: string },
    workspaceId: string,
    runId: string,
  ) => {
    const run = (
      await client.query<{
        user_id: string;
        status: string;
        kind: string;
        rows_total: number;
        parts_total: number;
      }>(
        "select user_id, status, kind, rows_total, parts_total from public.import_runs where workspace_id = $1 and id = $2 for update",
        [workspaceId, z.uuid().parse(runId)],
      )
    ).rows[0];
    if (!run || (run.user_id !== member.userId && member.role === "member"))
      throw new ApiError(404, "NOT_FOUND", "Import not found.");
    return run;
  };

  app.post<P>(base, async (request, reply) => {
    const created = await access(
      request,
      request.params.workspaceId,
      async (client, member) => {
        const input = startBody.parse(request.body);
        const busy = await client.query<{ n: number }>(
          "select count(*)::int as n from public.import_runs where workspace_id = $1 and status in ('uploading', 'queued', 'running') and created_at > statement_timestamp() - interval '1 day'",
          [request.params.workspaceId],
        );
        if (busy.rows[0]!.n >= 3)
          throw new ApiError(
            409,
            "CONFLICT",
            "Three imports are already in progress. Wait for one to finish or cancel it.",
          );
        const run = await client.query<{ id: string }>(
          `insert into public.import_runs (workspace_id, user_id, kind, options) values ($1, $2, $3, $4) returning id`,
          [
            request.params.workspaceId,
            member.userId,
            input.kind,
            JSON.stringify({ duplicates: input.duplicates, mode: input.mode }),
          ],
        );
        return { id: run.rows[0]!.id };
      },
    );
    return reply.code(201).send(created);
  });

  app.post<P>(`${base}/:runId/parts`, { bodyLimit }, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const run = await own(
        client,
        member,
        request.params.workspaceId,
        request.params.runId,
      );
      if (run.status !== "uploading")
        throw new ApiError(409, "CONFLICT", "This import has already started.");
      const input = partBody.parse(request.body);
      if (run.rows_total + input.rows.length > maxRunRows)
        throw new ApiError(
          400,
          "VALIDATION",
          `An import can have at most ${maxRunRows.toLocaleString("en")} rows.`,
        );
      const rows = z
        .array(run.kind === "companies" ? companyRow : contactRow)
        .parse(input.rows);
      await client.query(
        "insert into public.import_parts (run_id, seq, first_row, rows) values ($1, $2, $3, $4)",
        [
          request.params.runId,
          run.parts_total,
          run.rows_total,
          JSON.stringify(rows),
        ],
      );
      await client.query(
        "update public.import_runs set parts_total = parts_total + 1, rows_total = rows_total + $2 where id = $1",
        [request.params.runId, rows.length],
      );
      return { rowsTotal: run.rows_total + rows.length };
    }),
  );

  app.post<P>(`${base}/:runId/start`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const run = await own(
        client,
        member,
        request.params.workspaceId,
        request.params.runId,
      );
      if (run.status !== "uploading")
        throw new ApiError(409, "CONFLICT", "This import has already started.");
      if (!run.parts_total)
        throw new ApiError(400, "VALIDATION", "Add the rows first.");
      await client.query(
        "update public.import_runs set status = 'queued' where id = $1",
        [request.params.runId],
      );
      await enqueueJob(client, {
        kind: "import.run",
        workspaceId: request.params.workspaceId,
        payload: { runId: request.params.runId },
        dedupeKey: `import:${request.params.runId}`,
        maxAttempts: 5,
      });
      return { status: "queued" };
    }),
  );

  app.get<P>(`${base}/:runId`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      await own(
        client,
        member,
        request.params.workspaceId,
        request.params.runId,
      );
      return (
        await client.query(
          `select ${runSelect} from public.import_runs where id = $1`,
          [request.params.runId],
        )
      ).rows[0];
    }),
  );

  app.post<P>(`${base}/:runId/cancel`, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const run = await own(
        client,
        member,
        request.params.workspaceId,
        request.params.runId,
      );
      if (["done", "cancelled", "failed"].includes(run.status))
        throw new ApiError(
          409,
          "CONFLICT",
          "This import has already finished.",
        );
      // What was imported stays; the rest is dropped.
      await client.query(
        "update public.import_runs set status = 'cancelled', finished_at = statement_timestamp() where id = $1",
        [request.params.runId],
      );
      await client.query("delete from public.import_parts where run_id = $1", [
        request.params.runId,
      ]);
      return (
        await client.query(
          `select ${runSelect} from public.import_runs where id = $1`,
          [request.params.runId],
        )
      ).rows[0];
    }),
  );
}

type Counts = {
  created: number;
  updated: number;
  duplicate: number;
  invalid: number;
  missing: number;
  companiesCreated?: number;
  rows: { index: number; status: string; reason?: string }[];
};

/** Works through a run one part at a time, each in its own transaction together with the progress it records. */
export function importRunHandler(pool: Pool): JobHandler {
  return async (job) => {
    const runId = z.uuid().parse((job.payload as { runId?: string }).runId);
    try {
      for (;;) {
        const client = await pool.connect();
        try {
          await client.query("begin");
          const run = (
            await client.query<{
              workspace_id: string;
              user_id: string;
              kind: "companies" | "contacts";
              options: {
                duplicates: "skip" | "import";
                mode: "create" | "update" | "upsert";
              };
              status: string;
              parts_done: number;
              parts_total: number;
              problems: unknown[];
            }>(
              "select workspace_id, user_id, kind, options, status, parts_done, parts_total, problems from public.import_runs where id = $1 for update",
              [runId],
            )
          ).rows[0];
          if (!run || !["queued", "running"].includes(run.status)) {
            await client.query("rollback");
            return;
          }
          if (run.parts_done >= run.parts_total) {
            await client.query(
              "update public.import_runs set status = 'done', finished_at = statement_timestamp() where id = $1",
              [runId],
            );
            await client.query("commit");
            return;
          }
          const member = await client.query(
            "select 1 from public.workspace_members where workspace_id = $1 and user_id = $2",
            [run.workspace_id, run.user_id],
          );
          if (!member.rowCount)
            throw new ApiError(
              403,
              "FORBIDDEN",
              "The person who started this import is no longer in the workspace.",
            );
          const part = (
            await client.query<{ first_row: number; rows: unknown[] }>(
              "select first_row, rows from public.import_parts where run_id = $1 and seq = $2",
              [runId, run.parts_done],
            )
          ).rows[0];
          if (!part) throw new Error("An uploaded part is missing.");
          const input = { rows: part.rows, dryRun: false, ...run.options };
          const result = (await (run.kind === "companies"
            ? importCompanies(
                client,
                { userId: run.user_id },
                run.workspace_id,
                input as never,
              )
            : importContacts(
                client,
                { userId: run.user_id },
                run.workspace_id,
                input as never,
              ))) as Counts;
          const found = result.rows
            .filter((row) => row.status !== "create" && row.status !== "update")
            .map((row) => ({
              row: part.first_row + row.index + 1,
              status: row.status,
              reason: row.reason,
            }));
          const problems = [...run.problems, ...found].slice(0, maxProblems);
          await client.query(
            `update public.import_runs set status = 'running', parts_done = parts_done + 1, rows_done = rows_done + $2,
               created = created + $3, updated = updated + $4, duplicate = duplicate + $5, invalid = invalid + $6,
               missing = missing + $7, companies_created = companies_created + $8, problems = $9
             where id = $1`,
            [
              runId,
              part.rows.length,
              result.created,
              result.updated,
              result.duplicate,
              result.invalid,
              result.missing,
              result.companiesCreated ?? 0,
              JSON.stringify(problems),
            ],
          );
          await client.query(
            "delete from public.import_parts where run_id = $1 and seq = $2",
            [runId, run.parts_done],
          );
          await client.query("commit");
        } catch (error) {
          await client.query("rollback").catch(() => undefined);
          throw error;
        } finally {
          client.release();
        }
      }
    } catch (error) {
      if (job.attempt >= job.maxAttempts)
        await pool.query(
          "update public.import_runs set status = 'failed', error = $2, finished_at = statement_timestamp() where id = $1 and status in ('queued', 'running')",
          [
            runId,
            (error instanceof Error
              ? error.message
              : "The import failed."
            ).slice(0, 500),
          ],
        );
      throw error;
    }
  };
}
