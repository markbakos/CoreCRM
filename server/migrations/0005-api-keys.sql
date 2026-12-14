-- API keys: a script, an automation tool or an AI assistant acts as the person who made the key, never with more than they can do.
create table public.api_keys (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    name text not null check (char_length(name) between 1 and 80),
    -- the first characters of the key, shown in lists so a key can be recognised without revealing it
    prefix text not null check (char_length(prefix) between 8 and 20),
    key_hash bytea not null unique check (octet_length(key_hash) = 32),
    scopes text[] not null check (cardinality(scopes) between 1 and 60),
    -- the highest role the key may act with; the person's own role still applies on top
    role_ceiling text not null check (role_ceiling in ('admin', 'member')),
    created_by text not null references public.auth_users (id),
    created_at timestamptz not null default statement_timestamp(),
    expires_at timestamptz,
    last_used_at timestamptz,
    revoked_at timestamptz,
    -- writes become suggested changes that a person approves (used by the assistant connector)
    approval_mode boolean not null default false,
    rate_limit_per_min integer not null default 120 check (rate_limit_per_min between 1 and 6000)
);
create index api_keys_workspace_idx on public.api_keys (workspace_id, created_at desc);
create index api_keys_creator_idx on public.api_keys (created_by);
revoke all on table public.api_keys from public;
grant select, insert, update on public.api_keys to corecrm_runtime;

-- Changes made through a key say which key made them.
alter table public.activities add column api_key_id uuid references public.api_keys (id);

-- A retried request carries an Idempotency-Key; the answer to the first try is kept for a day and sent again.
create table public.idempotency_keys (
    -- a hash of the API key and the caller's Idempotency-Key, so keys cannot collide or be guessed across callers
    key_hash bytea primary key check (octet_length(key_hash) = 32),
    workspace_id uuid not null references public.workspaces (id),
    request_hash bytea not null check (octet_length(request_hash) = 32),
    response jsonb check (pg_column_size(response) <= 1048576),
    created_at timestamptz not null default statement_timestamp()
);
create index idempotency_keys_created_idx on public.idempotency_keys (created_at);
revoke all on table public.idempotency_keys from public;
grant select, insert, update, delete on public.idempotency_keys to corecrm_runtime;

-- Webhooks: where to tell other systems when something changes. Each change is queued per matching webhook in
-- the same transaction as the change itself, so nothing is missed and nothing is sent for a change that rolled back.
create table public.webhooks (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    name text not null check (char_length(name) between 1 and 80),
    url text not null check (char_length(url) <= 2000),
    -- used to sign each delivery; shown once when the webhook is made
    secret text not null check (char_length(secret) between 20 and 100),
    -- activity kinds to send, or '*' for all
    events text[] not null check (cardinality(events) between 1 and 60),
    active boolean not null default true,
    disabled_reason text check (char_length(disabled_reason) <= 200),
    consecutive_failures integer not null default 0,
    created_by text not null references public.auth_users (id),
    created_at timestamptz not null default statement_timestamp()
);
create index webhooks_workspace_idx on public.webhooks (workspace_id, created_at desc);
create table public.webhook_deliveries (
    id uuid primary key default gen_random_uuid(),
    webhook_id uuid not null references public.webhooks (id) on delete cascade,
    workspace_id uuid not null references public.workspaces (id),
    event_id uuid not null,
    kind text not null check (char_length(kind) <= 40),
    event jsonb not null check (pg_column_size(event) <= 32768),
    status text not null default 'pending' check (status in ('pending', 'success', 'failed', 'cancelled')),
    attempts integer not null default 0,
    response_status integer,
    error text check (char_length(error) <= 500),
    created_at timestamptz not null default statement_timestamp(),
    delivered_at timestamptz
);
create index webhook_deliveries_hook_idx on public.webhook_deliveries (webhook_id, created_at desc);
create index webhook_deliveries_created_idx on public.webhook_deliveries (created_at);
revoke all on table public.webhooks, public.webhook_deliveries from public;
grant select, insert, update, delete on public.webhooks, public.webhook_deliveries to corecrm_runtime;

-- Who did what to the workspace's access and data-leaving settings: keys, webhooks, members, exports, mail.
-- The application can add and (for retention) remove rows; nothing edits them.
create table public.audit_events (
    seq bigint generated always as identity primary key,
    id uuid not null unique default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    actor_id text,
    api_key_id uuid references public.api_keys (id),
    kind text not null check (char_length(kind) <= 40),
    subject text check (char_length(subject) <= 200),
    detail jsonb not null default '{}' check (pg_column_size(detail) <= 4096),
    occurred_at timestamptz not null default statement_timestamp()
);
create index audit_events_workspace_idx on public.audit_events (workspace_id, seq desc);
create index audit_events_kind_idx on public.audit_events (workspace_id, kind, seq desc);
create index audit_events_occurred_idx on public.audit_events (occurred_at);
revoke all on table public.audit_events from public;
grant select, insert, delete on public.audit_events to corecrm_runtime;

-- Changes an approval-mode key asked for, waiting for a person to approve, edit or reject them. Nothing is
-- done until someone approves; an approved change is carried out through the same route, as the key.
create table public.suggested_changes (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    api_key_id uuid not null references public.api_keys (id),
    route_id text not null check (char_length(route_id) <= 60),
    method text not null check (method in ('POST', 'PATCH', 'PUT', 'DELETE')),
    params jsonb not null default '{}' check (pg_column_size(params) <= 2048),
    body jsonb check (pg_column_size(body) <= 65536),
    -- the same request sent twice while waiting is one suggestion
    request_hash bytea not null check (octet_length(request_hash) = 32),
    status text not null default 'pending' check (status in ('pending', 'applied', 'failed', 'rejected')),
    created_at timestamptz not null default statement_timestamp(),
    decided_by text references public.auth_users (id),
    decided_at timestamptz,
    reject_reason text check (char_length(reject_reason) <= 300),
    result_status integer,
    error text check (char_length(error) <= 500)
);
create unique index suggested_changes_pending_idx on public.suggested_changes (api_key_id, request_hash) where status = 'pending';
create index suggested_changes_workspace_idx on public.suggested_changes (workspace_id, status, created_at desc);
revoke all on table public.suggested_changes from public;
grant select, insert, update, delete on public.suggested_changes to corecrm_runtime;
