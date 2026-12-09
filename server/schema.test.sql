\set ON_ERROR_STOP on

begin;
set local plpgsql.check_asserts = on;

do $$
declare
    home_workspace uuid;
    other_workspace uuid;
    home_company uuid;
    second_company uuid;
    other_company uuid;
    home_contact uuid;
    independent_contact uuid;
    other_contact uuid;
    linked_deal uuid;
    home_pipeline uuid;
    other_pipeline uuid;
    open_stage uuid;
    won_stage uuid;
    other_stage uuid;
    home_owner text := 'sql-test-owner';
    missing_id uuid := gen_random_uuid();
    failed_constraint text;
begin
    insert into public.workspaces (name) values ('Home') returning id into home_workspace;
    insert into public.workspaces (name) values ('Other') returning id into other_workspace;

    insert into public.pipelines (workspace_id, name, position) values (home_workspace, 'Sales', 0) returning id into home_pipeline;
    insert into public.pipelines (workspace_id, name, position) values (other_workspace, 'Sales', 0) returning id into other_pipeline;
    insert into public.pipeline_stages (workspace_id, pipeline_id, name, kind, position)
    values (home_workspace, home_pipeline, 'New', 'open', 0) returning id into open_stage;
    insert into public.pipeline_stages (workspace_id, pipeline_id, name, kind, position)
    values (home_workspace, home_pipeline, 'Won', 'won', 1) returning id into won_stage;
    insert into public.pipeline_stages (workspace_id, pipeline_id, name, kind, position)
    values (other_workspace, other_pipeline, 'New', 'open', 0) returning id into other_stage;

    insert into public.companies (workspace_id, name) values (home_workspace, 'Home Co') returning id into home_company;
    insert into public.companies (workspace_id, name) values (home_workspace, 'Second Co') returning id into second_company;
    insert into public.companies (workspace_id, name) values (other_workspace, 'Other Co') returning id into other_company;

    insert into public.contacts (workspace_id, company_id, name, email)
    values (home_workspace, home_company, 'Alex', 'shared@example.com') returning id into home_contact;
    insert into public.contacts (workspace_id, name, email)
    values (home_workspace, 'Chris', 'shared@example.com') returning id into independent_contact;
    insert into public.contacts (workspace_id, company_id, name)
    values (other_workspace, other_company, 'Pat') returning id into other_contact;

    insert into public.deals (workspace_id, pipeline_id, stage_id, company_id, contact_id, title, amount_minor)
    values (home_workspace, home_pipeline, open_stage, home_company, home_contact, 'Linked deal', 0) returning id into linked_deal;
    insert into public.deals (workspace_id, pipeline_id, stage_id, company_id, contact_id, title) values
        (home_workspace, home_pipeline, open_stage, null, null, 'Unlinked deal'),
        (home_workspace, home_pipeline, open_stage, home_company, null, 'Company only'),
        (home_workspace, home_pipeline, won_stage, null, home_contact, 'Contact only'),
        (home_workspace, home_pipeline, won_stage, home_company, independent_contact, 'Independent contact');

    assert (select count(*) = 2 from public.contacts
            where workspace_id = home_workspace and email = 'shared@example.com'), 'Shared emails must be allowed';
    assert (select count(*) = 4 from public.deals
            where workspace_id = home_workspace and amount_minor is null and currency = 'USD'), 'Unknown amounts must stay null';

    begin
        update public.contacts set company_id = other_company where id = home_contact;
        raise exception 'A contact accepted a company in another workspace';
    exception when foreign_key_violation then
        get stacked diagnostics failed_constraint = constraint_name;
        assert failed_constraint = 'contacts_company_fk';
    end;

    begin
        insert into public.deals (workspace_id, pipeline_id, stage_id, company_id, title)
        values (home_workspace, home_pipeline, open_stage, other_company, 'Cross-workspace company');
        raise exception 'A deal accepted a company in another workspace';
    exception when foreign_key_violation then
        get stacked diagnostics failed_constraint = constraint_name;
        assert failed_constraint = 'deals_company_fk';
    end;

    begin
        insert into public.deals (workspace_id, pipeline_id, stage_id, contact_id, title)
        values (home_workspace, home_pipeline, open_stage, other_contact, 'Cross-workspace contact');
        raise exception 'A deal accepted a contact in another workspace';
    exception when foreign_key_violation then
        get stacked diagnostics failed_constraint = constraint_name;
        assert failed_constraint = 'deals_contact_fk';
    end;

    begin
        insert into public.companies (workspace_id, name) values (missing_id, 'Orphan company');
        raise exception 'A company accepted a missing workspace';
    exception when foreign_key_violation then null;
    end;

    begin
        insert into public.contacts (workspace_id, company_id, name) values (home_workspace, missing_id, 'Orphan contact');
        raise exception 'A contact accepted a missing company';
    exception when foreign_key_violation then null;
    end;

    begin
        update public.deals set contact_id = missing_id where id = linked_deal;
        raise exception 'A deal accepted a missing contact';
    exception when foreign_key_violation then null;
    end;

    begin
        update public.deals set amount_minor = -1 where id = linked_deal;
        raise exception 'A deal accepted a negative amount';
    exception when check_violation then null;
    end;

    begin
        update public.deals set stage_id = other_stage where id = linked_deal;
        raise exception 'A deal accepted a stage from another workspace';
    exception when foreign_key_violation then
        get stacked diagnostics failed_constraint = constraint_name;
        assert failed_constraint = 'deals_stage_fk';
    end;

    begin
        update public.deals set stage_id = gen_random_uuid() where id = linked_deal;
        raise exception 'A deal accepted a missing stage';
    exception when foreign_key_violation then null;
    end;

    begin
        update public.deals set currency = 'euro' where id = linked_deal;
        raise exception 'A deal accepted a malformed currency code';
    exception when check_violation then null;
    end;

    update public.deals set position = 5 where id = linked_deal;
    assert (select version = 1 from public.deals where id = linked_deal), 'Reordering must not change the version';
    update public.deals set position = 0 where id = linked_deal;

    update public.deals set currency = 'EUR' where id = linked_deal;
    assert (select version = 2 from public.deals where id = linked_deal), 'Content changes must bump the version';
    assert (select currency = 'EUR' from public.deals where id = linked_deal), 'Deals must keep their own currency';

    begin
        update public.deals set owner_id = home_owner where id = linked_deal;
        raise exception 'A deal accepted an owner who is not a workspace member';
    exception when foreign_key_violation then
        get stacked diagnostics failed_constraint = constraint_name;
        assert failed_constraint = 'deals_owner_fk';
    end;

    begin
        delete from public.pipeline_stages where id = open_stage;
        raise exception 'A stage with deals was deleted';
    exception when restrict_violation then null;
    end;

    begin
        insert into public.deals (workspace_id, pipeline_id, stage_id, company_id, contact_id, title)
        values (home_workspace, home_pipeline, open_stage, second_company, home_contact, 'Mismatched deal');
        raise exception 'A new deal accepted mismatched companies';
    exception when check_violation then
        get stacked diagnostics failed_constraint = constraint_name;
        assert failed_constraint = 'deals_contact_company_match';
    end;

    begin
        update public.deals set company_id = second_company where id = linked_deal;
        raise exception 'Editing a deal allowed mismatched companies';
    exception when check_violation then
        get stacked diagnostics failed_constraint = constraint_name;
        assert failed_constraint = 'deals_contact_company_match';
    end;

    begin
        update public.contacts set company_id = second_company where id = independent_contact;
        raise exception 'Assigning an independent contact allowed mismatched companies';
    exception when check_violation then
        get stacked diagnostics failed_constraint = constraint_name;
        assert failed_constraint = 'deals_contact_company_match';
    end;

    update public.contacts set company_id = home_company where id = independent_contact;
    update public.contacts set company_id = null where id = independent_contact;
    update public.companies set archived_at = statement_timestamp() where id = home_company;
    update public.contacts set archived_at = statement_timestamp() where id = home_contact;
    update public.deals set archived_at = statement_timestamp() where id = linked_deal;

    assert exists (
        select 1 from public.deals as deal
        join public.contacts as contact on contact.workspace_id = deal.workspace_id and contact.id = deal.contact_id
        join public.companies as company on company.workspace_id = deal.workspace_id and company.id = deal.company_id
        where deal.id = linked_deal and contact.id = home_contact and company.id = home_company
          and contact.company_id = company.id
          and deal.archived_at is not null and company.archived_at is not null and contact.archived_at is not null
    ), 'Archiving must preserve links';

    begin
        update public.contacts set company_id = second_company where id = home_contact;
        raise exception 'Reassigning a contact broke the link on an archived deal';
    exception when check_violation then
        get stacked diagnostics failed_constraint = constraint_name;
        assert failed_constraint = 'deals_contact_company_match';
    end;

    begin
        delete from public.contacts where id = home_contact;
        raise exception 'Deleting a referenced contact succeeded';
    exception when foreign_key_violation or restrict_violation then null;
    end;

    begin
        delete from public.companies where id = home_company;
        raise exception 'Deleting a referenced company succeeded';
    exception when foreign_key_violation or restrict_violation then null;
    end;
end;
$$;

rollback;
