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

-- Password reset by email: the emailed token is stored only as a hash, works once, and the function that
-- applies it is the only way for the app to change a password.
create table public.password_resets (
    token_hash text primary key,
    user_id text not null references public.auth_users ("id") on delete cascade,
    expires_at timestamptz not null,
    used_at timestamptz,
    created_at timestamptz not null default statement_timestamp()
);
create index password_resets_user_idx on public.password_resets (user_id);

create function public.reset_password(p_token_hash text, p_password_hash text)
returns text language plpgsql security definer set search_path = pg_catalog as $$
declare
    pending public.password_resets;
begin
    select * into pending from public.password_resets where token_hash = p_token_hash for update;
    if not found or pending.used_at is not null or pending.expires_at <= statement_timestamp() then
        raise exception 'reset_invalid' using errcode = 'P0001';
    end if;
    update public.auth_accounts set password = p_password_hash, "updatedAt" = now()
    where "userId" = pending.user_id and "providerId" = 'credential';
    if not found then
        raise exception 'reset_invalid' using errcode = 'P0001';
    end if;
    update public.password_resets set used_at = statement_timestamp()
    where user_id = pending.user_id and used_at is null;
    -- A reset signs the person out everywhere.
    delete from public.auth_sessions where "userId" = pending.user_id;
    return pending.user_id;
end;
$$;

revoke all on table public.password_resets from public;
revoke execute on function public.reset_password(text, text) from public;
grant select, insert on public.password_resets to corecrm_runtime;
grant execute on function public.reset_password(text, text) to corecrm_runtime;

-- Notifications: an in-app inbox per person, their preferences, and quiet hours and digest settings.

create table public.notifications (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    user_id text not null,
    kind text not null check (char_length(kind) between 1 and 40),
    subject_type text check (subject_type in ('company', 'contact', 'deal', 'task')),
    subject_id uuid,
    title text not null check (char_length(title) between 1 and 200),
    body text not null default '' check (char_length(body) <= 1000),
    data jsonb not null default '{}' check (pg_column_size(data) <= 4096),
    -- the same event for the same person is recorded once
    dedupe_key text check (char_length(dedupe_key) <= 200),
    created_at timestamptz not null default statement_timestamp(),
    read_at timestamptz,
    constraint notifications_member_fk foreign key (workspace_id, user_id)
        references public.workspace_members (workspace_id, user_id) on delete cascade
);
create unique index notifications_dedupe_idx on public.notifications (user_id, dedupe_key) where dedupe_key is not null;
create index notifications_inbox_idx on public.notifications (user_id, workspace_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id, workspace_id) where read_at is null;

create table public.notification_prefs (
    workspace_id uuid not null,
    user_id text not null,
    kind text not null check (char_length(kind) between 1 and 40),
    in_app boolean not null default true,
    email boolean not null default false,
    primary key (workspace_id, user_id, kind),
    constraint notification_prefs_member_fk foreign key (workspace_id, user_id)
        references public.workspace_members (workspace_id, user_id) on delete cascade
);

create table public.user_settings (
    workspace_id uuid not null,
    user_id text not null,
    quiet_start time,
    quiet_end time,
    digest_enabled boolean not null default false,
    digest_time time not null default '08:00',
    time_zone text check (char_length(time_zone) <= 64),
    primary key (workspace_id, user_id),
    constraint user_settings_member_fk foreign key (workspace_id, user_id)
        references public.workspace_members (workspace_id, user_id) on delete cascade,
    check ((quiet_start is null) = (quiet_end is null))
);

revoke all on table public.notifications, public.notification_prefs, public.user_settings from public;
grant select, insert, update, delete on public.notifications, public.notification_prefs, public.user_settings to corecrm_runtime;

-- Tasks: a reminder before they are due, snoozing, and repeating.
alter table public.tasks
    add column remind_before_minutes integer check (remind_before_minutes in (0, 15, 60, 1440)),
    add column snoozed_until timestamptz,
    add column recurrence jsonb check (recurrence is null or (pg_column_size(recurrence) <= 1024 and due_on is not null)),
    -- which repeat this is, counting the first as 1
    add column recur_count integer not null default 1 check (recur_count > 0);



-- Stalled deals, and the nightly checks' results.
alter table public.pipelines add column stalled_after_days integer check (stalled_after_days between 1 and 365);

create table public.health_reports (
    workspace_id uuid not null references public.workspaces (id),
    kind text not null check (char_length(kind) <= 40),
    ran_at timestamptz not null default statement_timestamp(),
    result jsonb not null check (pg_column_size(result) <= 65536),
    primary key (workspace_id, kind)
);
revoke all on table public.health_reports from public;
grant select, insert, update, delete on public.health_reports to corecrm_runtime;
grant delete on public.password_resets to corecrm_runtime;

-- Watching records, and who a note mentions.
alter table public.notes add column mentions text[] not null default '{}' check (cardinality(mentions) <= 20);

create table public.watches (
    workspace_id uuid not null,
    user_id text not null,
    subject_type text not null check (subject_type in ('company', 'contact', 'deal')),
    subject_id uuid not null,
    created_at timestamptz not null default statement_timestamp(),
    primary key (user_id, subject_type, subject_id),
    constraint watches_member_fk foreign key (workspace_id, user_id)
        references public.workspace_members (workspace_id, user_id) on delete cascade
);
create index watches_subject_idx on public.watches (workspace_id, subject_type, subject_id);
revoke all on table public.watches from public;
grant select, insert, delete on public.watches to corecrm_runtime;

-- A private link for subscribing to your tasks from a calendar app.
alter table public.user_settings add column ics_token_hash text unique;

-- Large imports: a run is uploaded in parts, then worked through in the background, a part at a time.
create table public.import_runs (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    user_id text not null,
    kind text not null check (kind in ('companies', 'contacts')),
    options jsonb not null check (pg_column_size(options) <= 1024),
    status text not null default 'uploading' check (status in ('uploading', 'queued', 'running', 'done', 'cancelled', 'failed')),
    parts_total integer not null default 0,
    parts_done integer not null default 0,
    rows_total integer not null default 0 check (rows_total <= 100000),
    rows_done integer not null default 0,
    created integer not null default 0,
    updated integer not null default 0,
    duplicate integer not null default 0,
    invalid integer not null default 0,
    missing integer not null default 0,
    companies_created integer not null default 0,
    -- the first problems found, with their row numbers, for the report
    problems jsonb not null default '[]' check (pg_column_size(problems) <= 262144),
    error text check (char_length(error) <= 500),
    created_at timestamptz not null default statement_timestamp(),
    finished_at timestamptz
);
create index import_runs_workspace_idx on public.import_runs (workspace_id, created_at desc);

create table public.import_parts (
    run_id uuid not null references public.import_runs (id) on delete cascade,
    seq integer not null check (seq >= 0),
    first_row integer not null check (first_row >= 0),
    rows jsonb not null check (pg_column_size(rows) <= 16777216),
    primary key (run_id, seq)
);
revoke all on table public.import_runs, public.import_parts from public;
grant select, insert, update, delete on public.import_runs, public.import_parts to corecrm_runtime;

-- Push notifications to phones and browsers: this installation's signing keys, and each device that subscribed.
create table public.instance_settings (
    key text primary key check (char_length(key) <= 60),
    value jsonb not null check (pg_column_size(value) <= 8192)
);
create table public.push_subscriptions (
    id uuid primary key default gen_random_uuid(),
    user_id text not null references public.auth_users (id) on delete cascade,
    endpoint text not null unique check (char_length(endpoint) <= 1000),
    p256dh text not null check (char_length(p256dh) <= 200),
    auth text not null check (char_length(auth) <= 100),
    created_at timestamptz not null default statement_timestamp()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.notification_prefs add column push boolean not null default false;
revoke all on table public.instance_settings, public.push_subscriptions from public;
grant select, insert on public.instance_settings to corecrm_runtime;
grant select, insert, update, delete on public.push_subscriptions to corecrm_runtime;

-- The health report shows which database version is running.
grant select on public.schema_version to corecrm_runtime;
