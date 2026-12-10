import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { WorkspaceAccess } from "./roles.js";
import { escapeLike } from "./filters.js";

const perType = 5;
const querySchema = z.strictObject({ q: z.string().trim().min(1).max(100) });

type Hit = {
  type: "company" | "contact" | "deal" | "task" | "note";
  id: string;
  title: string;
  subtitle: string;
  // The record to open when the hit itself has no screen of its own (a task or a note).
  recordType: "company" | "contact" | "deal" | null;
  recordId: string | null;
};

// One search over every kind of record, matching any part of the text, best matches first.
export function registerSearchRoutes(
  app: FastifyInstance,
  access: WorkspaceAccess,
) {
  app.get<{ Params: { workspaceId: string }; Querystring: unknown }>(
    "/api/workspaces/:workspaceId/search",
    async (request) =>
      access(request, request.params.workspaceId, async (client) => {
        const { q } = querySchema.parse(request.query);
        const needle = q.toLowerCase();
        const escaped = escapeLike(needle);
        const params = [
          request.params.workspaceId,
          `%${escaped}%`,
          needle,
          `${escaped}%`,
        ];
        const rank = (text: string) =>
          `order by (${text} = $3) desc, (${text} like $4) desc, ${text}, id limit ${perType}`;
        const run = async (sql: string, values = params) =>
          (await client.query<Hit>(sql, values)).rows;
        const companies = await run(
          `select 'company' as type, id, name as title, coalesce(domain, industry, '') as subtitle,
             null::text as "recordType", null::uuid as "recordId"
           from public.companies where workspace_id = $1 and archived_at is null
             and (lower(name) like $2 escape '\\' or lower(domain) like $2 escape '\\')
           ${rank("lower(name)")}`,
        );
        const contacts = await run(
          `select 'contact' as type, id, name as title,
             concat_ws(' · ', nullif(job_title, ''), email) as subtitle,
             null::text as "recordType", null::uuid as "recordId"
           from public.contacts where workspace_id = $1 and archived_at is null
             and (lower(name) like $2 escape '\\' or lower(email) like $2 escape '\\'
               or exists (select 1 from public.contact_methods m where m.workspace_id = contacts.workspace_id
                 and m.contact_id = contacts.id and lower(m.value) like $2 escape '\\'))
           ${rank("lower(name)")}`,
        );
        const deals = await run(
          `select 'deal' as type, d.id, d.title, coalesce(c.name, '') as subtitle,
             null::text as "recordType", null::uuid as "recordId"
           from public.deals d
           left join public.companies c on c.workspace_id = d.workspace_id and c.id = d.company_id
           where d.workspace_id = $1 and d.archived_at is null and lower(d.title) like $2 escape '\\'
           ${rank("lower(d.title)").replace(/, id limit/, ", d.id limit")}`,
        );
        const tasks = await run(
          `select 'task' as type, t.id, t.title,
             coalesce(c.name, k.name, d.title, '') as subtitle,
             case when t.company_id is not null then 'company' when t.contact_id is not null then 'contact'
                  when t.deal_id is not null then 'deal' end as "recordType",
             coalesce(t.company_id, t.contact_id, t.deal_id) as "recordId"
           from public.tasks t
           left join public.companies c on c.workspace_id = t.workspace_id and c.id = t.company_id
           left join public.contacts k on k.workspace_id = t.workspace_id and k.id = t.contact_id
           left join public.deals d on d.workspace_id = t.workspace_id and d.id = t.deal_id
           where t.workspace_id = $1 and t.archived_at is null and t.completed_at is null
             and lower(t.title) like $2 escape '\\'
           ${rank("lower(t.title)").replace(/, id limit/, ", t.id limit")}`,
        );
        const notes = await run(
          `select 'note' as type, n.id,
             substr(n.body, greatest(position($3 in lower(n.body)) - 30, 1), 90) as title,
             coalesce(c.name, k.name, d.title, '') as subtitle,
             n.subject_type as "recordType", n.subject_id as "recordId"
           from public.notes n
           left join public.companies c on c.workspace_id = n.workspace_id and n.subject_type = 'company' and c.id = n.subject_id
           left join public.contacts k on k.workspace_id = n.workspace_id and n.subject_type = 'contact' and k.id = n.subject_id
           left join public.deals d on d.workspace_id = n.workspace_id and n.subject_type = 'deal' and d.id = n.subject_id
           where n.workspace_id = $1 and lower(n.body) like $2 escape '\\'
           order by n.created_at desc, n.id limit ${perType}`,
          params.slice(0, 3),
        );
        return {
          items: [...companies, ...contacts, ...deals, ...tasks, ...notes],
        };
      }),
  );
}
