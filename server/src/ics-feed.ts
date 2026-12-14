import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import { throttle } from "./database-guards.js";
import { renderIcs, type IcsEvent } from "./ics.js";
import { zonedToUtc } from "./reminders.js";
import type { WorkspaceAccess } from "./roles.js";

const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/**
 * A private link per person and workspace that calendar apps can subscribe to. Anyone who has the link can
 * read that person's tasks, so it can be replaced (the old one stops working at once) or turned off.
 */
export function registerIcsRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
  pool: Pool,
  origin: string,
) {
  const path = "/api/workspaces/:workspaceId/calendar-feed";
  type P = { Params: { workspaceId: string } };

  app.get<P>(path, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const row = await client.query(
        "select 1 from public.user_settings where workspace_id = $1 and user_id = $2 and ics_token_hash is not null",
        [request.params.workspaceId, member.userId],
      );
      return { enabled: row.rowCount === 1 };
    }),
  );

  // The link is shown once, here; only a hash is kept.
  app.post<P>(path, async (request) =>
    access(request, request.params.workspaceId, async (client, member) => {
      const token = randomBytes(32).toString("base64url");
      await client.query(
        `insert into public.user_settings (workspace_id, user_id, ics_token_hash) values ($1, $2, $3)
         on conflict (workspace_id, user_id) do update set ics_token_hash = excluded.ics_token_hash`,
        [request.params.workspaceId, member.userId, hash(token)],
      );
      return {
        enabled: true,
        url: `${origin}/api/calendar.ics?token=${token}`,
      };
    }),
  );

  app.delete<P>(path, async (request, reply) => {
    await access(
      request,
      request.params.workspaceId,
      async (client, member) => {
        await client.query(
          "update public.user_settings set ics_token_hash = null where workspace_id = $1 and user_id = $2",
          [request.params.workspaceId, member.userId],
        );
      },
    );
    return reply.code(204).send();
  });

  // Calendar apps cannot sign in, so the link itself is the credential. A wrong one shows nothing.
  app.get<{ Querystring: { token?: string } }>(
    "/api/calendar.ics",
    async (request, reply) => {
      await throttle(pool, `ics:${request.ip}`, 60_000, 60);
      const token = z.string().min(20).max(100).safeParse(request.query.token);
      const owner = token.success
        ? (
            await pool.query<{
              workspace_id: string;
              user_id: string;
              time_zone: string;
              name: string;
            }>(
              `select s.workspace_id, s.user_id, coalesce(s.time_zone, w.time_zone) as time_zone, w.name
             from public.user_settings s join public.workspaces w on w.id = s.workspace_id
             where s.ics_token_hash = $1`,
              [hash(token.data)],
            )
          ).rows[0]
        : undefined;
      if (!owner)
        return reply.code(404).send({
          error: "NOT_FOUND",
          message: "This calendar link is not valid.",
        });
      const tasks = await pool.query<{
        id: string;
        title: string;
        due_on: string;
        due_time: string | null;
        completed_at: Date | null;
        record: string | null;
      }>(
        `select t.id, t.title, t.due_on::text, to_char(t.due_time, 'HH24:MI') as due_time, t.completed_at,
              coalesce(c.name, k.name, d.title) as record
       from public.tasks t
       left join public.companies c on c.workspace_id = t.workspace_id and c.id = t.company_id
       left join public.contacts k on k.workspace_id = t.workspace_id and k.id = t.contact_id
       left join public.deals d on d.workspace_id = t.workspace_id and d.id = t.deal_id
       where t.workspace_id = $1 and t.assignee_id = $2 and t.archived_at is null and t.due_on is not null
         and t.due_on >= current_date - 30 and t.due_on <= current_date + 365
       order by t.due_on, t.id limit 2000`,
        [owner.workspace_id, owner.user_id],
      );
      const deals = await pool.query<{
        id: string;
        title: string;
        close: string;
      }>(
        `select d.id, d.title, d.expected_close_on::text as close from public.deals d
       join public.pipeline_stages s on s.workspace_id = d.workspace_id and s.pipeline_id = d.pipeline_id and s.id = d.stage_id
       where d.workspace_id = $1 and d.owner_id = $2 and d.archived_at is null and s.kind = 'open'
         and d.expected_close_on between current_date - 30 and current_date + 365 limit 1000`,
        [owner.workspace_id, owner.user_id],
      );
      const events: IcsEvent[] = [
        ...tasks.rows.map((t) => ({
          uid: `task-${t.id}@corecrm`,
          title: t.title,
          ...(t.record ? { description: t.record } : {}),
          start: t.due_time
            ? zonedToUtc(t.due_on, t.due_time, owner.time_zone)
            : t.due_on,
          done: t.completed_at !== null,
        })),
        ...deals.rows.map((d) => ({
          uid: `deal-${d.id}@corecrm`,
          title: `Expected close: ${d.title}`,
          start: d.close,
        })),
      ];
      return reply
        .header("content-type", "text/calendar; charset=utf-8")
        .header("cache-control", "private, max-age=300")
        .header("x-content-type-options", "nosniff")
        .send(renderIcs(`${owner.name} tasks`, events));
    },
  );
}
