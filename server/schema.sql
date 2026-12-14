-- The complete current schema, used to create a new database. Upgrades of existing
-- databases are the numbered files in server/migrations (see the README there).
begin;

create extension if not exists pg_trgm;

-- Core schema generated for the pinned authentication library; applied only at bootstrap.
create table "auth_users" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" boolean not null, "image" text, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz default CURRENT_TIMESTAMP not null);

create table "auth_sessions" ("id" text not null primary key, "expiresAt" timestamptz not null, "token" text not null unique, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz not null, "ipAddress" text, "userAgent" text, "userId" text not null references "auth_users" ("id") on delete cascade);

create table "auth_accounts" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "auth_users" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamptz, "refreshTokenExpiresAt" timestamptz, "scope" text, "password" text, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz not null);

create table "auth_verifications" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" timestamptz not null, "createdAt" timestamptz default CURRENT_TIMESTAMP not null, "updatedAt" timestamptz default CURRENT_TIMESTAMP not null);

create table "auth_rate_limits" ("id" text not null primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null);

create index "auth_sessions_userId_idx" on "auth_sessions" ("userId");

create index "auth_accounts_userId_idx" on "auth_accounts" ("userId");

create index "auth_verifications_identifier_idx" on "auth_verifications" ("identifier");

create table public.workspaces (
    id uuid primary key default gen_random_uuid(),
    name text not null check (char_length(name) <= 100 and name ~ '[^[:space:]]'),
    default_currency text not null default 'USD' check (default_currency ~ '^[A-Z]{3}$'),
    time_zone text not null default 'UTC' check (char_length(time_zone) <= 64),
    close_reasons text[] not null default '{}'
        check (cardinality(close_reasons) <= 20 and char_length(array_to_string(close_reasons, E'\n')) <= 2000),
    created_at timestamptz not null default statement_timestamp(),
    updated_at timestamptz not null default statement_timestamp()
);

create table public.workspace_members (
    workspace_id uuid not null references public.workspaces (id),
    user_id text not null references public.auth_users (id),
    role text not null check (role in ('owner', 'admin', 'member')),
    primary key (workspace_id, user_id)
);

create index workspace_members_user_idx on public.workspace_members (user_id, workspace_id);
create unique index workspace_one_owner_idx on public.workspace_members (workspace_id) where role = 'owner';

create table public.workspace_invitations (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    email text not null check (char_length(email) <= 254 and email = lower(email)),
    role text not null check (role in ('admin', 'member')),
    token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
    invited_by text not null references public.auth_users (id),
    expires_at timestamptz not null,
    accepted_at timestamptz,
    accepted_by text references public.auth_users (id),
    revoked_at timestamptz,
    created_at timestamptz not null default statement_timestamp(),
    check (accepted_at is null or revoked_at is null)
);

-- Resending replaces the pending invitation, so only one can be open per address.
create unique index workspace_invitations_pending_idx on public.workspace_invitations (workspace_id, email)
    where accepted_at is null and revoked_at is null;

create table public.companies (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    creation_key uuid,
    creation_hash text check (creation_hash is null or creation_hash ~ '^[0-9a-f]{64}$'),
    name text not null check (char_length(name) <= 100 and name ~ '[^[:space:]]'),
    domain text check (char_length(domain) <= 253),
    industry text check (char_length(industry) <= 100),
    notes text not null default '' check (char_length(notes) <= 5000),
    archived_at timestamptz,
    version integer not null default 1 check (version > 0),
    created_at timestamptz not null default statement_timestamp(),
    updated_at timestamptz not null default statement_timestamp(),
    unique (workspace_id, creation_key),
    unique (workspace_id, id)
);

create table public.contacts (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    creation_key uuid,
    creation_hash text check (creation_hash is null or creation_hash ~ '^[0-9a-f]{64}$'),
    company_id uuid,
    name text not null check (char_length(name) <= 100 and name ~ '[^[:space:]]'),
    email text check (char_length(email) <= 254),
    phone text check (char_length(phone) <= 50),
    job_title text check (char_length(job_title) <= 100),
    notes text not null default '' check (char_length(notes) <= 5000),
    archived_at timestamptz,
    version integer not null default 1 check (version > 0),
    created_at timestamptz not null default statement_timestamp(),
    updated_at timestamptz not null default statement_timestamp(),
    unique (workspace_id, creation_key),
    unique (workspace_id, id),
    constraint contacts_company_fk foreign key (workspace_id, company_id)
        references public.companies (workspace_id, id) on delete restrict
);

create table public.pipelines (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    name text not null check (char_length(name) <= 100 and name ~ '[^[:space:]]'),
    position integer not null check (position >= 0),
    archived_at timestamptz,
    stalled_after_days integer check (stalled_after_days between 1 and 365),
    version integer not null default 1 check (version > 0),
    created_at timestamptz not null default statement_timestamp(),
    updated_at timestamptz not null default statement_timestamp(),
    unique (workspace_id, id)
);

create table public.pipeline_stages (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null,
    pipeline_id uuid not null,
    name text not null check (char_length(name) <= 60 and name ~ '[^[:space:]]'),
    kind text not null check (kind in ('open', 'won', 'lost')),
    position integer not null check (position >= 0),
    unique (workspace_id, pipeline_id, id),
    constraint pipeline_stages_pipeline_fk foreign key (workspace_id, pipeline_id)
        references public.pipelines (workspace_id, id) on delete restrict
);

create index pipelines_workspace_idx on public.pipelines (workspace_id, position, id);
create index pipeline_stages_pipeline_idx on public.pipeline_stages (workspace_id, pipeline_id, position, id);

create table public.deals (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    creation_key uuid,
    creation_hash text check (creation_hash is null or creation_hash ~ '^[0-9a-f]{64}$'),
    company_id uuid,
    contact_id uuid,
    owner_id text,
    pipeline_id uuid not null,
    stage_id uuid not null,
    position integer not null default 0 check (position >= 0),
    title text not null check (char_length(title) <= 120 and title ~ '[^[:space:]]'),
    amount_minor bigint check (amount_minor >= 0 and amount_minor <= 9007199254740991),
    currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
    expected_close_on date,
    close_reason text check (char_length(close_reason) <= 200),
    notes text not null default '' check (char_length(notes) <= 5000),
    archived_at timestamptz,
    version integer not null default 1 check (version > 0),
    created_at timestamptz not null default statement_timestamp(),
    updated_at timestamptz not null default statement_timestamp(),
    unique (workspace_id, creation_key),
    unique (workspace_id, id),
    constraint deals_stage_fk foreign key (workspace_id, pipeline_id, stage_id)
        references public.pipeline_stages (workspace_id, pipeline_id, id) on delete restrict,
    constraint deals_owner_fk foreign key (workspace_id, owner_id)
        references public.workspace_members (workspace_id, user_id) on delete restrict,
    constraint deals_company_fk foreign key (workspace_id, company_id)
        references public.companies (workspace_id, id) on delete restrict,
    constraint deals_contact_fk foreign key (workspace_id, contact_id)
        references public.contacts (workspace_id, id) on delete restrict
);

create index companies_name_idx on public.companies (workspace_id, lower(name), id);
create index contacts_name_idx on public.contacts (workspace_id, lower(name), id);

create index contacts_company_idx on public.contacts (workspace_id, company_id);
create index deals_company_idx on public.deals (workspace_id, company_id);
create index deals_contact_idx on public.deals (workspace_id, contact_id);
create index deals_stage_idx on public.deals (workspace_id, pipeline_id, stage_id, position, id);
create index deals_owner_idx on public.deals (workspace_id, owner_id);

create function public.check_deal_contact_company() returns trigger
language plpgsql set search_path = pg_catalog as $$
declare
    contact_company_id uuid;
begin
    -- Write a row version to serialize this check with contact company changes, even at Repeatable Read.
    update public.contacts as contact
    set company_id = contact.company_id
    where contact.workspace_id = new.workspace_id and contact.id = new.contact_id
    returning contact.company_id into contact_company_id;

    if contact_company_id <> new.company_id then
        raise check_violation using
            constraint = 'deals_contact_company_match',
            message = 'Deal and contact companies must match when both are set.';
    end if;
    return null;
end;
$$;

create trigger check_deal_contact_company
after insert or update of workspace_id, company_id, contact_id on public.deals
for each row when (new.company_id is not null and new.contact_id is not null)
execute function public.check_deal_contact_company();

create function public.check_contact_deal_companies() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
    if exists (
        select 1 from public.deals
        where workspace_id = new.workspace_id and contact_id = new.id
          and company_id <> new.company_id
    ) then
        raise check_violation using
            constraint = 'deals_contact_company_match',
            message = 'Deal and contact companies must match when both are set.';
    end if;
    return null;
end;
$$;

create trigger check_contact_deal_companies
after update of workspace_id, id, company_id on public.contacts
for each row when (
    new.company_id is not null and
    (old.workspace_id, old.id, old.company_id) is distinct from (new.workspace_id, new.id, new.company_id)
)
execute function public.check_contact_deal_companies();

create function public.set_updated_at() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
    new.updated_at := statement_timestamp();
    if tg_table_name in ('companies', 'contacts', 'pipelines', 'tasks', 'custom_fields', 'views') then
        new.version := old.version + 1;
    end if;
    return new;
end;
$$;

create trigger set_updated_at before update on public.workspaces
for each row when (old.* is distinct from new.*) execute function public.set_updated_at();

create trigger set_updated_at before update on public.companies
for each row when (old.* is distinct from new.*) execute function public.set_updated_at();

create trigger set_updated_at before update on public.contacts
for each row when (old.* is distinct from new.*) execute function public.set_updated_at();

create trigger set_updated_at before update on public.pipelines
for each row when (old.* is distinct from new.*) execute function public.set_updated_at();

-- Reordering within a board changes only the position, so it must not invalidate other editors' versions.
create function public.set_deal_updated_at() returns trigger
language plpgsql set search_path = pg_catalog as $$
declare
    probe public.deals;
begin
    probe := new;
    probe.position := old.position;
    if probe is not distinct from old then
        return new;
    end if;
    new.updated_at := statement_timestamp();
    new.version := old.version + 1;
    return new;
end;
$$;

create trigger set_updated_at before update on public.deals
for each row when (old.* is distinct from new.*) execute function public.set_deal_updated_at();

-- The runtime login cannot create identities or edit memberships directly. These functions
-- are the only paths, and each enforces the invariants itself (single owner, no owner edits).
create function public.accept_invitation(p_token_hash text, p_user_id text, p_name text, p_password_hash text)
returns uuid language plpgsql security definer set search_path = pg_catalog as $$
declare
    invitation public.workspace_invitations;
begin
    select * into invitation from public.workspace_invitations where token_hash = p_token_hash for update;
    if not found or invitation.accepted_at is not null or invitation.revoked_at is not null
       or invitation.expires_at <= statement_timestamp() then
        raise exception 'invitation_invalid' using errcode = 'P0001';
    end if;
    begin
        insert into public.auth_users (id, name, email, "emailVerified", "createdAt", "updatedAt")
        values (p_user_id, p_name, invitation.email, false, now(), now());
    exception when unique_violation then
        raise exception 'account_exists' using errcode = 'P0001';
    end;
    insert into public.auth_accounts (id, "userId", "accountId", "providerId", password, "createdAt", "updatedAt")
    values (gen_random_uuid()::text, p_user_id, p_user_id, 'credential', p_password_hash, now(), now());
    insert into public.workspace_members (workspace_id, user_id, role)
    values (invitation.workspace_id, p_user_id, invitation.role);
    update public.workspace_invitations set accepted_at = statement_timestamp(), accepted_by = p_user_id
    where id = invitation.id;
    return invitation.workspace_id;
end;
$$;

create function public.accept_invitation_existing(p_token_hash text, p_user_id text)
returns uuid language plpgsql security definer set search_path = pg_catalog as $$
declare
    invitation public.workspace_invitations;
    account_email text;
begin
    select * into invitation from public.workspace_invitations where token_hash = p_token_hash for update;
    if not found or invitation.accepted_at is not null or invitation.revoked_at is not null
       or invitation.expires_at <= statement_timestamp() then
        raise exception 'invitation_invalid' using errcode = 'P0001';
    end if;
    select lower(email) into account_email from public.auth_users where id = p_user_id;
    if account_email is distinct from invitation.email then
        raise exception 'invitation_email_mismatch' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.workspace_members where workspace_id = invitation.workspace_id and user_id = p_user_id) then
        raise exception 'already_member' using errcode = 'P0001';
    end if;
    insert into public.workspace_members (workspace_id, user_id, role)
    values (invitation.workspace_id, p_user_id, invitation.role);
    update public.workspace_invitations set accepted_at = statement_timestamp(), accepted_by = p_user_id
    where id = invitation.id;
    return invitation.workspace_id;
end;
$$;

create function public.setup_first_owner(
    p_user_id text, p_name text, p_email text, p_password_hash text,
    p_workspace text, p_currency text, p_pipeline text, p_stages jsonb)
returns uuid language plpgsql security definer set search_path = pg_catalog as $$
declare
    workspace_id uuid;
    pipeline_id uuid;
    stage jsonb;
    stage_position int := 0;
begin
    -- Same lock as the owner command, so the two can never both succeed.
    perform pg_advisory_xact_lock(19401731);
    if exists (select 1 from public.auth_users) or exists (select 1 from public.workspaces) then
        raise exception 'setup_closed' using errcode = 'P0001';
    end if;
    insert into public.auth_users (id, name, email, "emailVerified", "createdAt", "updatedAt")
    values (p_user_id, p_name, p_email, false, now(), now());
    insert into public.auth_accounts (id, "userId", "accountId", "providerId", password, "createdAt", "updatedAt")
    values (gen_random_uuid()::text, p_user_id, p_user_id, 'credential', p_password_hash, now(), now());
    insert into public.workspaces (name, default_currency) values (p_workspace, p_currency)
    returning id into workspace_id;
    insert into public.workspace_members (workspace_id, user_id, role) values (workspace_id, p_user_id, 'owner');
    insert into public.pipelines (workspace_id, name, position) values (workspace_id, p_pipeline, 0)
    returning id into pipeline_id;
    for stage in select * from jsonb_array_elements(p_stages) loop
        insert into public.pipeline_stages (workspace_id, pipeline_id, name, kind, position)
        values (workspace_id, pipeline_id, stage ->> 'name', stage ->> 'kind', stage_position);
        stage_position := stage_position + 1;
    end loop;
    return workspace_id;
end;
$$;

create function public.change_member_role(p_workspace uuid, p_actor text, p_target text, p_role text)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare
    actor_role text;
    target_role text;
begin
    select role into actor_role from public.workspace_members where workspace_id = p_workspace and user_id = p_actor for update;
    if actor_role is null or actor_role = 'member' then
        raise exception 'forbidden' using errcode = 'P0001';
    end if;
    select role into target_role from public.workspace_members where workspace_id = p_workspace and user_id = p_target for update;
    if target_role is null then
        raise exception 'not_found' using errcode = 'P0001';
    end if;
    if target_role = 'owner' or p_role not in ('admin', 'member') then
        raise exception 'invalid_change' using errcode = 'P0001';
    end if;
    update public.workspace_members set role = p_role where workspace_id = p_workspace and user_id = p_target;
end;
$$;

create function public.remove_member(p_workspace uuid, p_actor text, p_target text, p_reassign text)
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

create function public.transfer_ownership(p_workspace uuid, p_actor text, p_target text)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare
    actor_role text;
    target_role text;
begin
    select role into actor_role from public.workspace_members where workspace_id = p_workspace and user_id = p_actor for update;
    if actor_role is distinct from 'owner' then
        raise exception 'forbidden' using errcode = 'P0001';
    end if;
    select role into target_role from public.workspace_members where workspace_id = p_workspace and user_id = p_target for update;
    if target_role is null or target_role = 'owner' then
        raise exception 'invalid_change' using errcode = 'P0001';
    end if;
    update public.workspace_members set role = 'admin' where workspace_id = p_workspace and user_id = p_actor;
    update public.workspace_members set role = 'owner' where workspace_id = p_workspace and user_id = p_target;
end;
$$;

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
    remind_before_minutes integer check (remind_before_minutes in (0, 15, 60, 1440)),
    snoozed_until timestamptz,
    recurrence jsonb check (recurrence is null or (pg_column_size(recurrence) <= 1024 and due_on is not null)),
    recur_count integer not null default 1 check (recur_count > 0),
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
    mentions text[] not null default '{}' check (cardinality(mentions) <= 20),
    author_id text not null,
    edited_at timestamptz,
    created_at timestamptz not null default statement_timestamp(),
    unique (workspace_id, id)
);
create index notes_subject_idx on public.notes (workspace_id, subject_type, subject_id);
create index notes_body_trgm_idx on public.notes using gin (lower(body) gin_trgm_ops);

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

create table public.activities (
    seq bigint generated always as identity primary key,
    id uuid not null unique default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    actor_id text,
    subject_type text not null check (subject_type in ('company', 'contact', 'deal')),
    subject_id uuid not null,
    kind text not null check (char_length(kind) <= 40),
    payload jsonb not null default '{}' check (pg_column_size(payload) <= 16384),
    occurred_at timestamptz not null default statement_timestamp(),
    api_key_id uuid references public.api_keys (id)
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

-- Custom fields, extra emails and phones, tags, saved views and merges.
create table public.custom_fields (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    entity text not null check (entity in ('company', 'contact', 'deal')),
    key text not null check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
    label text not null check (char_length(label) <= 60 and label ~ '[^[:space:]]'),
    type text not null check (type in ('text', 'longtext', 'number', 'money', 'date', 'checkbox',
        'choice', 'multichoice', 'url', 'email', 'phone', 'user')),
    options jsonb not null default '{}' check (pg_column_size(options) <= 8192),
    required boolean not null default false,
    default_value jsonb check (pg_column_size(default_value) <= 2048),
    help text check (char_length(help) <= 200),
    position integer not null default 0,
    pinned boolean not null default false,
    archived_at timestamptz,
    version integer not null default 1 check (version > 0),
    created_at timestamptz not null default statement_timestamp(),
    updated_at timestamptz not null default statement_timestamp(),
    unique (workspace_id, entity, key),
    unique (workspace_id, id)
);
create trigger set_updated_at before update on public.custom_fields
    for each row when (old.* is distinct from new.*) execute function public.set_updated_at();

alter table public.companies add column custom jsonb not null default '{}' check (pg_column_size(custom) <= 32768);
alter table public.contacts add column custom jsonb not null default '{}' check (pg_column_size(custom) <= 32768);
alter table public.deals add column custom jsonb not null default '{}' check (pg_column_size(custom) <= 32768);

-- Further emails and phone numbers of a contact. The main one stays on the contact itself.
create table public.contact_methods (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    contact_id uuid not null,
    kind text not null check (kind in ('email', 'phone')),
    label text not null default 'work' check (label in ('work', 'home', 'mobile', 'other')),
    value text not null check (char_length(value) <= 254 and value ~ '[^[:space:]]'),
    value_normalized text not null check (char_length(value_normalized) <= 254),
    position integer not null default 0,
    created_at timestamptz not null default statement_timestamp(),
    constraint contact_methods_contact_fk foreign key (workspace_id, contact_id)
        references public.contacts (workspace_id, id) on delete cascade,
    unique (workspace_id, contact_id, kind, value_normalized)
);
create index contact_methods_lookup_idx on public.contact_methods (workspace_id, kind, value_normalized);

create table public.tags (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    name text not null check (char_length(name) <= 40 and name ~ '[^[:space:]]'),
    color text not null default 'gray' check (color in ('gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple')),
    created_at timestamptz not null default statement_timestamp(),
    unique (workspace_id, id)
);
create unique index tags_name_idx on public.tags (workspace_id, lower(name));

create table public.record_tags (
    workspace_id uuid not null,
    tag_id uuid not null,
    subject_type text not null check (subject_type in ('company', 'contact', 'deal')),
    subject_id uuid not null,
    created_at timestamptz not null default statement_timestamp(),
    primary key (tag_id, subject_type, subject_id),
    constraint record_tags_tag_fk foreign key (workspace_id, tag_id)
        references public.tags (workspace_id, id) on delete cascade
);
create index record_tags_subject_idx on public.record_tags (workspace_id, subject_type, subject_id);

create table public.views (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    entity text not null check (entity in ('company', 'contact', 'deal', 'task')),
    name text not null check (char_length(name) <= 60 and name ~ '[^[:space:]]'),
    -- null means shared with everyone in the workspace
    owner_id text,
    config jsonb not null check (pg_column_size(config) <= 16384),
    is_default boolean not null default false,
    position integer not null default 0,
    archived_at timestamptz,
    version integer not null default 1 check (version > 0),
    created_by text not null,
    created_at timestamptz not null default statement_timestamp(),
    updated_at timestamptz not null default statement_timestamp()
);
create index views_entity_idx on public.views (workspace_id, entity) where archived_at is null;
create unique index views_default_idx on public.views (workspace_id, entity)
    where is_default and owner_id is null and archived_at is null;
create trigger set_updated_at before update on public.views
    for each row when (old.* is distinct from new.*) execute function public.set_updated_at();

create table public.merges (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    entity text not null check (entity in ('company', 'contact')),
    survivor_id uuid not null,
    merged_id uuid not null,
    snapshot jsonb not null check (pg_column_size(snapshot) <= 1048576),
    merged_by text not null,
    merged_at timestamptz not null default statement_timestamp(),
    undone_at timestamptz
);
create index merges_survivor_idx on public.merges (workspace_id, entity, survivor_id);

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
    push boolean not null default false,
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
    ics_token_hash text unique,
    primary key (workspace_id, user_id),
    constraint user_settings_member_fk foreign key (workspace_id, user_id)
        references public.workspace_members (workspace_id, user_id) on delete cascade,
    check ((quiet_start is null) = (quiet_end is null))
);

create table public.health_reports (
    workspace_id uuid not null references public.workspaces (id),
    kind text not null check (char_length(kind) <= 40),
    ran_at timestamptz not null default statement_timestamp(),
    result jsonb not null check (pg_column_size(result) <= 65536),
    primary key (workspace_id, kind)
);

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
revoke all on table public.workspaces, public.companies, public.contacts, public.deals,
    public.pipelines, public.pipeline_stages, public.workspace_invitations,
    public.tasks, public.notes, public.activities, public.custom_fields, public.contact_methods,
    public.tags, public.record_tags, public.views, public.merges, public.jobs, public.mail_settings, public.mail_log, public.password_resets,
    public.notifications, public.notification_prefs, public.user_settings, public.health_reports, public.watches,
    public.import_runs, public.import_parts, public.instance_settings, public.push_subscriptions from public;
revoke execute on function public.reset_password(text, text) from public;
revoke execute on function public.accept_invitation(text, text, text, text),
    public.accept_invitation_existing(text, text), public.change_member_role(uuid, text, text, text),
    public.remove_member(uuid, text, text, text), public.transfer_ownership(uuid, text, text),
    public.setup_first_owner(text, text, text, text, text, text, text, jsonb) from public;
revoke execute on function public.check_deal_contact_company(), public.check_contact_deal_companies(),
    public.set_updated_at(), public.set_deal_updated_at() from public;

-- Runtime cannot create identities, alter memberships, own tables or run DDL.
do $$ begin
    if not exists (select 1 from pg_catalog.pg_roles where rolname = 'corecrm_runtime') then
        create role corecrm_runtime nologin;
    end if;
end $$;
revoke all on table public.auth_users, public.auth_accounts, public.auth_sessions,
    public.auth_verifications, public.auth_rate_limits, public.workspace_members from public;
grant usage on schema public to corecrm_runtime;
grant execute on function public.accept_invitation(text, text, text, text),
    public.accept_invitation_existing(text, text), public.change_member_role(uuid, text, text, text),
    public.remove_member(uuid, text, text, text), public.transfer_ownership(uuid, text, text),
    public.setup_first_owner(text, text, text, text, text, text, text, jsonb) to corecrm_runtime;
grant select, insert, update on public.workspace_invitations to corecrm_runtime;
grant select on public.auth_users, public.auth_accounts, public.workspace_members,
    public.workspaces to corecrm_runtime;
grant select, insert, update, delete on public.auth_sessions, public.auth_rate_limits to corecrm_runtime;
grant select, insert, update on public.companies, public.contacts, public.deals,
    public.pipelines to corecrm_runtime;
grant select, insert, update, delete on public.pipeline_stages to corecrm_runtime;
grant update (name, default_currency, time_zone, close_reasons) on public.workspaces to corecrm_runtime;
grant select, insert, update on public.tasks, public.notes, public.custom_fields, public.views,
    public.merges to corecrm_runtime;
grant select, insert, update, delete on public.contact_methods, public.tags to corecrm_runtime;
grant select, insert, delete on public.record_tags to corecrm_runtime;
grant select, insert, update, delete on public.jobs, public.mail_settings, public.mail_log to corecrm_runtime;
grant select, insert, delete on public.password_resets to corecrm_runtime;
grant select, insert, update, delete on public.health_reports to corecrm_runtime;
grant select, insert, delete on public.watches to corecrm_runtime;
grant select, insert, update, delete on public.import_runs, public.import_parts to corecrm_runtime;
revoke all on table public.api_keys from public;
grant select, insert, update on public.api_keys to corecrm_runtime;
revoke all on table public.webhooks, public.webhook_deliveries from public;
grant select, insert, update, delete on public.webhooks, public.webhook_deliveries to corecrm_runtime;
revoke all on table public.audit_events from public;
grant select, insert, delete on public.audit_events to corecrm_runtime;
revoke all on table public.suggested_changes from public;
grant select, insert, update, delete on public.suggested_changes to corecrm_runtime;
revoke all on table public.idempotency_keys from public;
grant select, insert, update, delete on public.idempotency_keys to corecrm_runtime;
grant select, insert on public.instance_settings to corecrm_runtime;
grant select, insert, update, delete on public.push_subscriptions to corecrm_runtime;
grant select, insert, update, delete on public.notifications, public.notification_prefs, public.user_settings to corecrm_runtime;
grant execute on function public.reset_password(text, text) to corecrm_runtime;
-- The timeline is append-only for the application.
grant select, insert on public.activities to corecrm_runtime;

-- Which schema version this database is at. Migrations move it forward.
create table public.schema_version (version integer not null);
create unique index schema_version_single_row on public.schema_version ((true));
insert into public.schema_version (version) values (5);
revoke all on table public.schema_version from public;
grant select on public.schema_version to corecrm_runtime;

commit;
