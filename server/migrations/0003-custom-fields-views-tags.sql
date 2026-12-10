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
create index companies_custom_idx on public.companies using gin (custom jsonb_path_ops);
create index contacts_custom_idx on public.contacts using gin (custom jsonb_path_ops);
create index deals_custom_idx on public.deals using gin (custom jsonb_path_ops);
-- Name order is how lists are shown, so keep it cheap to page through.
create index companies_name_sort_idx on public.companies (workspace_id, lower(name), id);
create index contacts_name_sort_idx on public.contacts (workspace_id, lower(name), id);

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

-- Tables with their own version also bump it on every change.
create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = pg_catalog as $$
begin
    new.updated_at := statement_timestamp();
    if tg_table_name in ('companies', 'contacts', 'pipelines', 'tasks', 'custom_fields', 'views') then
        new.version := old.version + 1;
    end if;
    return new;
end;
$$;

revoke all on table public.custom_fields, public.contact_methods, public.tags, public.record_tags,
    public.views, public.merges from public;
grant select, insert, update on public.custom_fields, public.views, public.merges to corecrm_runtime;
grant select, insert, update, delete on public.contact_methods, public.tags to corecrm_runtime;
grant select, insert, delete on public.record_tags to corecrm_runtime;
