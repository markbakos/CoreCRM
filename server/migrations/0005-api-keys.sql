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
