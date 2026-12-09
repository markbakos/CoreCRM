-- Editable pre-release bootstrap for a fresh database.
begin;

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

create table public.deals (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id),
    company_id uuid,
    contact_id uuid,
    title text not null check (char_length(title) <= 120 and title ~ '[^[:space:]]'),
    amount_minor bigint check (amount_minor >= 0),
    currency text not null default 'USD' check (currency = 'USD'),
    -- shortcut: six fixed UI stages, replace when configurable pipelines ship.
    stage text not null check (stage in ('New', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost')),
    next_action text not null default '' check (char_length(next_action) <= 160),
    notes text not null default '' check (char_length(notes) <= 5000),
    archived_at timestamptz,
    version integer not null default 1 check (version > 0),
    created_at timestamptz not null default statement_timestamp(),
    updated_at timestamptz not null default statement_timestamp(),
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
    if tg_table_name in ('companies', 'contacts', 'deals') then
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

create trigger set_updated_at before update on public.deals
for each row when (old.* is distinct from new.*) execute function public.set_updated_at();

revoke all on table public.workspaces, public.companies, public.contacts, public.deals from public;
revoke execute on function public.check_deal_contact_company(), public.check_contact_deal_companies(),
    public.set_updated_at() from public;

-- Runtime cannot create identities, alter memberships, own tables or run DDL.
do $$ begin
    if not exists (select 1 from pg_catalog.pg_roles where rolname = 'corecrm_runtime') then
        create role corecrm_runtime nologin;
    end if;
end $$;
revoke all on table public.auth_users, public.auth_accounts, public.auth_sessions,
    public.auth_verifications, public.auth_rate_limits, public.workspace_members from public;
grant usage on schema public to corecrm_runtime;
grant select on public.auth_users, public.auth_accounts, public.workspace_members,
    public.workspaces to corecrm_runtime;
grant select, insert, update, delete on public.auth_sessions, public.auth_rate_limits to corecrm_runtime;
grant select, insert, update on public.companies, public.contacts, public.deals to corecrm_runtime;

commit;
