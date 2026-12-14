-- Background jobs: a queue the server works through, restart-safe, with retries and a log of failures.

create table public.jobs (
    id uuid primary key default gen_random_uuid(),
    -- null for work that belongs to the whole installation
    workspace_id uuid references public.workspaces (id),
    kind text not null check (char_length(kind) between 1 and 60),
    payload jsonb not null default '{}' check (pg_column_size(payload) <= 65536),
    -- at most one job per key, ever; enqueueing the same key again does nothing
    dedupe_key text check (char_length(dedupe_key) <= 200),
    status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'cancelled')),
    run_at timestamptz not null default statement_timestamp(),
    attempts integer not null default 0 check (attempts >= 0),
    max_attempts integer not null default 5 check (max_attempts between 1 and 20),
    -- a running job whose lease has passed was left behind by a stopped worker
    locked_until timestamptz,
    last_error text check (char_length(last_error) <= 500),
    created_at timestamptz not null default statement_timestamp(),
    finished_at timestamptz
);
create unique index jobs_dedupe_idx on public.jobs (dedupe_key) where dedupe_key is not null;
create index jobs_due_idx on public.jobs (run_at) where status = 'queued';
create index jobs_lease_idx on public.jobs (locked_until) where status = 'running';
create index jobs_workspace_idx on public.jobs (workspace_id, created_at desc);

revoke all on table public.jobs from public;
grant select, insert, update, delete on public.jobs to corecrm_runtime;
