import type { Pool } from "pg";
import type { JobHandler } from "./jobs.js";
import { loadFieldDefs, normaliseValue } from "./custom-values.js";
import { emailPerson, notify } from "./notifications.js";
import { cleanOldDeliveries } from "./webhooks.js";
import { cleanOldAudit } from "./audit.js";

// What runs on a schedule: stalled deals, the daily digest, tidying old rows and the nightly data check.
export const schedules = [
  { kind: "deals.stalled", everyMs: 3_600_000 },
  { kind: "digest.send", everyMs: 900_000 },
  { kind: "maintenance.clean", everyMs: 86_400_000 },
  { kind: "health.consistency", everyMs: 86_400_000 },
];

// Open deals whose pipeline has a "stalled after" limit, that have had no activity for that long and have no task coming up.
const stalledFrom = `public.deals d
  join public.workspaces w on w.id = d.workspace_id
  join public.pipelines p on p.workspace_id = d.workspace_id and p.id = d.pipeline_id
  join public.pipeline_stages s on s.workspace_id = d.workspace_id and s.pipeline_id = d.pipeline_id and s.id = d.stage_id
  cross join lateral (
    select greatest(d.updated_at, coalesce(max(a.occurred_at), d.created_at)) as at
    from public.activities a
    where a.workspace_id = d.workspace_id and a.subject_type = 'deal' and a.subject_id = d.id) last
  where d.archived_at is null and p.archived_at is null and s.kind = 'open'
    and p.stalled_after_days is not null and d.owner_id is not null
    and last.at < statement_timestamp() - p.stalled_after_days * interval '1 day'
    and not exists (select 1 from public.tasks t where t.workspace_id = d.workspace_id and t.deal_id = d.id
      and t.completed_at is null and t.archived_at is null
      and t.due_on >= (statement_timestamp() at time zone w.time_zone)::date)`;

type StalledDeal = {
  id: string;
  title: string;
  workspace_id: string;
  owner_id: string;
  days: number;
  last_at: Date;
};
const stalledSelect = `select d.id, d.title, d.workspace_id, d.owner_id, p.stalled_after_days as days, last.at as last_at`;

/** Tells each deal's owner once per stretch of silence: a new activity restarts the clock, and a later stall is a new notice. */
export function stalledDealsHandler(pool: Pool): JobHandler {
  return async () => {
    const stalled = await pool.query<StalledDeal>(
      `${stalledSelect} from ${stalledFrom} order by last.at limit 500`,
    );
    for (const deal of stalled.rows)
      await notify(pool, {
        workspaceId: deal.workspace_id,
        userId: deal.owner_id,
        kind: "stalled_deal",
        title: `${deal.title} has gone quiet`,
        body: `No activity for ${deal.days} days or more, and no task planned.`,
        subject: { type: "deal", id: deal.id },
        dedupeKey: `stalled:${deal.id}:${Math.floor(deal.last_at.getTime() / 1000)}`,
      });
  };
}

const listed = 8;
const line = (rows: { title: string }[], total: number) =>
  `${rows.map((r) => `• ${r.title}`).join("\n")}${total > rows.length ? `\n…and ${total - rows.length} more` : ""}`;

/** Emails each person who turned the digest on, once a day after their chosen time, unless there is nothing to say. */
export function digestHandler(pool: Pool): JobHandler {
  return async () => {
    const due = await pool.query<{
      workspace_id: string;
      user_id: string;
      day: string;
    }>(
      `select s.workspace_id, s.user_id,
              (statement_timestamp() at time zone tz.name)::date::text as day
       from public.user_settings s join public.workspaces w on w.id = s.workspace_id
       cross join lateral (select coalesce(s.time_zone, w.time_zone) as name) tz
       where s.digest_enabled
         and extract(epoch from ((statement_timestamp() at time zone tz.name)::time - s.digest_time)) between 0 and 21600`,
    );
    for (const row of due.rows) {
      const tasks = await pool.query<{ title: string; bucket: string }>(
        `select t.title, b.bucket from public.tasks t join public.workspaces w on w.id = t.workspace_id
         cross join lateral (select case
           when t.due_on < (statement_timestamp() at time zone w.time_zone)::date
             or (t.due_on = (statement_timestamp() at time zone w.time_zone)::date and t.due_time is not null
                 and t.due_time < (statement_timestamp() at time zone w.time_zone)::time) then 'overdue'
           when t.due_on = (statement_timestamp() at time zone w.time_zone)::date then 'today' end as bucket) b
         where t.workspace_id = $1 and t.assignee_id = $2 and t.completed_at is null and t.archived_at is null
           and b.bucket is not null order by t.due_on, t.due_time nulls last limit 200`,
        [row.workspace_id, row.user_id],
      );
      const stalled = await pool.query<{ title: string }>(
        `select d.title from ${stalledFrom} and d.workspace_id = $1 and d.owner_id = $2 order by last.at limit 200`,
        [row.workspace_id, row.user_id],
      );
      const overdue = tasks.rows.filter((t) => t.bucket === "overdue");
      const today = tasks.rows.filter((t) => t.bucket === "today");
      if (!overdue.length && !today.length && !stalled.rows.length) continue;
      const paragraphs = [
        overdue.length &&
          `Overdue (${overdue.length})\n${line(overdue.slice(0, listed), overdue.length)}`,
        today.length &&
          `Due today (${today.length})\n${line(today.slice(0, listed), today.length)}`,
        stalled.rows.length &&
          `Deals gone quiet (${stalled.rows.length})\n${line(stalled.rows.slice(0, listed), stalled.rows.length)}`,
      ].filter((p): p is string => typeof p === "string");
      await emailPerson(pool, {
        workspaceId: row.workspace_id,
        userId: row.user_id,
        kind: "digest",
        title: "Your CoreCRM day",
        paragraphs,
        dedupeKey: `digest:${row.workspace_id}:${row.day}`,
      });
    }
  };
}

/** Removes what is no longer needed: expired reset links, old mail log lines, and old read notifications. */
export function maintenanceHandler(pool: Pool): JobHandler {
  return async () => {
    await pool.query(
      "delete from public.password_resets where expires_at < statement_timestamp() - interval '1 day'",
    );
    await pool.query(
      "delete from public.mail_log where created_at < statement_timestamp() - interval '90 days'",
    );
    await cleanOldDeliveries(pool);
    await cleanOldAudit(pool);
    await pool.query(
      "delete from public.suggested_changes where status <> 'pending' and decided_at < statement_timestamp() - interval '90 days'",
    );
    await pool.query(
      "delete from public.idempotency_keys where created_at < statement_timestamp() - interval '1 day'",
    );
    await pool.query(
      "delete from public.import_runs where created_at < statement_timestamp() - interval '30 days' and status <> 'running'",
    );
    await pool.query(
      "delete from public.notifications where created_at < statement_timestamp() - interval '180 days' or (read_at is not null and read_at < statement_timestamp() - interval '30 days')",
    );
  };
}

export type Violation = {
  entity: string;
  id: string;
  field: string;
  problem: string;
};
const entityTables = {
  company: "companies",
  contact: "contacts",
  deal: "deals",
} as const;
const maxScanned = 100_000;
const maxKept = 50;

/**
 * Checks every record's custom field values against the field definitions, reporting values that would not
 * be accepted today (an unknown field, a value of the wrong kind, a missing required one).
 */
export function consistencyHandler(pool: Pool): JobHandler {
  return async () => {
    const workspaces = await pool.query<{ id: string }>(
      "select id from public.workspaces",
    );
    const client = await pool.connect();
    try {
      for (const { id: workspaceId } of workspaces.rows) {
        const members = new Set(
          (
            await client.query<{ user_id: string }>(
              "select user_id from public.workspace_members where workspace_id = $1",
              [workspaceId],
            )
          ).rows.map((r) => r.user_id),
        );
        const violations: Violation[] = [];
        let total = 0;
        let scanned = 0;
        for (const [entity, table] of Object.entries(entityTables)) {
          const everyDef = await loadFieldDefs(
            client,
            workspaceId,
            entity as keyof typeof entityTables,
          );
          // Values of archived fields are kept on purpose, so they are neither unknown nor checked.
          const known = new Set(everyDef.map((d) => d.key));
          const defs = everyDef.filter((d) => !d.archivedAt);
          let after = "00000000-0000-0000-0000-000000000000";
          for (;;) {
            if (scanned >= maxScanned) break;
            const rows = await client.query<{
              id: string;
              custom: Record<string, unknown>;
            }>(
              `select id, custom from public.${table}
               where workspace_id = $1 and archived_at is null and id > $2 order by id limit 500`,
              [workspaceId, after],
            );
            if (!rows.rowCount) break;
            for (const row of rows.rows) {
              scanned += 1;
              after = row.id;
              const problems: { field: string; problem: string }[] = [];
              for (const key of Object.keys(row.custom))
                if (!known.has(key))
                  problems.push({ field: key, problem: "No such field." });
              for (const def of defs) {
                const value = row.custom[def.key];
                if (value === undefined || value === null) {
                  if (def.required)
                    problems.push({
                      field: def.key,
                      problem: "Required, but empty.",
                    });
                  continue;
                }
                try {
                  normaliseValue(def, value, { memberIds: members });
                } catch (error) {
                  problems.push({
                    field: def.key,
                    problem:
                      error instanceof Error ? error.message : "Invalid value.",
                  });
                }
              }
              total += problems.length;
              for (const p of problems)
                if (violations.length < maxKept)
                  violations.push({ entity, id: row.id, ...p });
            }
          }
        }
        await client.query(
          `insert into public.health_reports (workspace_id, kind, result) values ($1, 'consistency', $2)
           on conflict (workspace_id, kind) do update set ran_at = statement_timestamp(), result = excluded.result`,
          [
            workspaceId,
            JSON.stringify({
              scanned,
              problems: total,
              // shortcut: stops after 100,000 records per workspace; raise it or page the scan if a workspace grows beyond that.
              complete: scanned < maxScanned,
              examples: violations,
            }),
          ],
        );
      }
    } finally {
      client.release();
    }
  };
}
