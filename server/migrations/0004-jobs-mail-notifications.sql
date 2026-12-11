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

-- Email: optional. A workspace can have its own SMTP settings; without them the server's SMTP_URL is used, and without that nothing is sent.

create table public.mail_settings (
    workspace_id uuid primary key references public.workspaces (id),
    host text not null check (char_length(host) between 1 and 253),
    port integer not null check (port between 1 and 65535),
    security text not null check (security in ('none', 'starttls', 'tls')),
    username text check (char_length(username) <= 254),
    -- AES-256-GCM with a key derived from AUTH_SECRET; never returned by any route
    password_enc bytea check (octet_length(password_enc) <= 1024),
    from_name text check (char_length(from_name) <= 100),
    from_address text not null check (char_length(from_address) <= 254),
    last_test_at timestamptz,
    last_test_ok boolean,
    last_test_error text check (char_length(last_test_error) <= 500),
    version integer not null default 1 check (version > 0),
    updated_at timestamptz not null default statement_timestamp()
);

create table public.mail_log (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    to_address text not null check (char_length(to_address) <= 254),
    kind text not null check (char_length(kind) between 1 and 40),
    subject text not null check (char_length(subject) <= 200),
    status text not null check (status in ('queued', 'sent', 'failed', 'suppressed')),
    error text check (char_length(error) <= 500),
    created_at timestamptz not null default statement_timestamp(),
    updated_at timestamptz not null default statement_timestamp()
);
create index mail_log_workspace_idx on public.mail_log (workspace_id, created_at desc);

revoke all on table public.mail_settings, public.mail_log from public;
grant select, insert, update, delete on public.mail_settings, public.mail_log to corecrm_runtime;
