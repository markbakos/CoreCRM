-- Tasks, notes, the record timeline, search and deal close details.

create extension if not exists pg_trgm;

alter table public.workspaces
    add column time_zone text not null default 'UTC' check (char_length(time_zone) <= 64),
    add column close_reasons text[] not null default '{}'
        check (cardinality(close_reasons) <= 20 and char_length(array_to_string(close_reasons, E'\n')) <= 2000);
grant update (time_zone, close_reasons) on public.workspaces to corecrm_runtime;

alter table public.deals
    add column expected_close_on date,
    add column close_reason text check (char_length(close_reason) <= 200),
    add constraint deals_workspace_id_id_key unique (workspace_id, id);

create table public.tasks (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    creation_key uuid,
    creation_hash text check (creation_hash is null or creation_hash ~ '^[0-9a-f]{64}$'),
    title text not null check (char_length(title) <= 200 and title ~ '[^[:space:]]'),
    assignee_id text,
    company_id uuid,
    contact_id uuid,
    deal_id uuid,
    due_on date,
    due_time time check (due_time is null or due_on is not null),
    completed_at timestamptz,
    completed_by text,
    archived_at timestamptz,
    created_by text not null,
    version integer not null default 1 check (version > 0),
    created_at timestamptz not null default statement_timestamp(),
    updated_at timestamptz not null default statement_timestamp(),
    unique (workspace_id, creation_key),
    constraint tasks_one_record check (num_nonnulls(company_id, contact_id, deal_id) <= 1),
    constraint tasks_assignee_fk foreign key (workspace_id, assignee_id)
        references public.workspace_members (workspace_id, user_id) on delete restrict,
    constraint tasks_company_fk foreign key (workspace_id, company_id)
        references public.companies (workspace_id, id) on delete restrict,
    constraint tasks_contact_fk foreign key (workspace_id, contact_id)
        references public.contacts (workspace_id, id) on delete restrict,
    constraint tasks_deal_fk foreign key (workspace_id, deal_id)
        references public.deals (workspace_id, id) on delete restrict
);
create index tasks_assignee_idx on public.tasks (workspace_id, assignee_id, due_on, due_time, id)
    where completed_at is null and archived_at is null;
create index tasks_deal_idx on public.tasks (workspace_id, deal_id) where deal_id is not null;
create index tasks_contact_idx on public.tasks (workspace_id, contact_id) where contact_id is not null;
create index tasks_company_idx on public.tasks (workspace_id, company_id) where company_id is not null;
create index tasks_title_trgm_idx on public.tasks using gin (lower(title) gin_trgm_ops);
create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
    new.updated_at := statement_timestamp();
    if tg_table_name in ('companies', 'contacts', 'pipelines', 'tasks') then
        new.version := old.version + 1;
    end if;
    return new;
end;
$$;
create trigger set_updated_at before update on public.tasks
    for each row when (old.* is distinct from new.*) execute function public.set_updated_at();

create table public.notes (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    subject_type text not null check (subject_type in ('company', 'contact', 'deal')),
    subject_id uuid not null,
    kind text not null check (kind in ('note', 'call', 'meeting')),
    body text not null check (char_length(body) <= 5000 and body ~ '[^[:space:]]'),
    pinned boolean not null default false,
    author_id text not null,
    edited_at timestamptz,
    created_at timestamptz not null default statement_timestamp(),
    unique (workspace_id, id)
);
create index notes_subject_idx on public.notes (workspace_id, subject_type, subject_id);
create index notes_body_trgm_idx on public.notes using gin (lower(body) gin_trgm_ops);

create table public.activities (
    seq bigint generated always as identity primary key,
    id uuid not null unique default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    actor_id text,
    subject_type text not null check (subject_type in ('company', 'contact', 'deal')),
    subject_id uuid not null,
    kind text not null check (char_length(kind) <= 40),
    payload jsonb not null default '{}' check (pg_column_size(payload) <= 16384),
    occurred_at timestamptz not null default statement_timestamp()
);
create index activities_subject_idx on public.activities
    (workspace_id, subject_type, subject_id, occurred_at desc, seq desc);
create index activities_feed_idx on public.activities (workspace_id, occurred_at desc, seq desc);

-- Search by part of a name, email, domain or title.
create index companies_name_trgm_idx on public.companies using gin (lower(name) gin_trgm_ops);
create index companies_domain_trgm_idx on public.companies using gin (lower(domain) gin_trgm_ops);
create index contacts_name_trgm_idx on public.contacts using gin (lower(name) gin_trgm_ops);
create index contacts_email_trgm_idx on public.contacts using gin (lower(email) gin_trgm_ops);
create index deals_title_trgm_idx on public.deals using gin (lower(title) gin_trgm_ops);

-- A deal's free-text next action becomes a real task, so no text is lost.
insert into public.tasks (workspace_id, title, assignee_id, deal_id, created_by)
select d.workspace_id, d.next_action, d.owner_id, d.id,
       coalesce(d.owner_id, (select m.user_id from public.workspace_members m
                              where m.workspace_id = d.workspace_id and m.role = 'owner'))
from public.deals d
where d.archived_at is null and d.next_action ~ '[^[:space:]]'
  and exists (select 1 from public.pipeline_stages s
               where s.workspace_id = d.workspace_id and s.id = d.stage_id and s.kind = 'open');
alter table public.deals drop column next_action;

-- Removing a member also hands over their tasks.
create or replace function public.remove_member(p_workspace uuid, p_actor text, p_target text, p_reassign text)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare
    actor_role text;
    target_role text;
begin
    select role into actor_role from public.workspace_members where workspace_id = p_workspace and user_id = p_actor for update;
    if actor_role is null then
        raise exception 'forbidden' using errcode = 'P0001';
    end if;
    select role into target_role from public.workspace_members where workspace_id = p_workspace and user_id = p_target for update;
    if target_role is null then
        raise exception 'not_found' using errcode = 'P0001';
    end if;
    if target_role = 'owner' then
        raise exception 'owner_cannot_leave' using errcode = 'P0001';
    end if;
    if p_actor <> p_target and (actor_role = 'member' or (actor_role = 'admin' and target_role <> 'member')) then
        raise exception 'forbidden' using errcode = 'P0001';
    end if;
    if p_reassign is not null and (p_reassign = p_target or not exists (
        select 1 from public.workspace_members where workspace_id = p_workspace and user_id = p_reassign)) then
        raise exception 'invalid_reassign' using errcode = 'P0001';
    end if;
    update public.deals set owner_id = p_reassign where workspace_id = p_workspace and owner_id = p_target;
    update public.tasks set assignee_id = p_reassign where workspace_id = p_workspace and assignee_id = p_target;
    delete from public.workspace_members where workspace_id = p_workspace and user_id = p_target;
end;
$$;

revoke all on table public.tasks, public.notes, public.activities from public;
grant select, insert, update on public.tasks, public.notes to corecrm_runtime;
-- The timeline is append-only for the application.
grant select, insert on public.activities to corecrm_runtime;
