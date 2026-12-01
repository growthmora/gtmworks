begin;
create extension if not exists pgtap with schema extensions;
select plan(6);
-- #1091 (spec #1089): a new Company and a new Member get nothing from features that left the product. Every way a
-- Company is made (first run, an Owner link, company add), adding a Member, and claiming an Invite link write no row in
-- any switched-off table. The list below is every table the register puts in the group off; tests/database-functions.test.mjs
-- keeps it equal to the register.
do $$ declare tables text; begin
 select string_agg(format('%I.%I',schemaname,tablename),',') into tables from pg_tables where schemaname='public';
 execute 'truncate '||tables||' restart identity cascade';
end $$;
truncate auth.users cascade;
insert into public.setup_claim(closed) values(false);
insert into public.company_engines(id,address,key_encrypted) values
 ('e1091000-0000-4000-8000-000000000001','http://engine:8642','cipher'),
 ('e1091000-0000-4000-8000-000000000002','http://engine:8642','cipher'),
 ('e1091000-0000-4000-8000-000000000003','http://engine:8642','cipher');
insert into auth.users(id,email) values
 ('90000000-0000-0000-0000-000000000109','first@example.test'),
 ('90000000-0000-0000-0000-000000000110','second@example.test'),
 ('90000000-0000-0000-0000-000000000111','invited@example.test'),
 ('90000000-0000-0000-0000-000000000112','link-owner@example.test');
create temporary table off_tables(name text primary key) on commit drop;
insert into off_tables(name) values
 ('agent_access_requests'),
 ('agent_change_proposals'),
 ('agent_handovers'),
 ('agent_morning_leases'),
 ('agent_profile_leftovers'),
 ('agent_profiles'),
 ('agent_requests'),
 ('agent_rules'),
 ('approval_steps'),
 ('channel_agents'),
 ('channel_archives'),
 ('channel_attachments'),
 ('channel_invitees'),
 ('channel_messages'),
 ('channel_notes'),
 ('channel_people'),
 ('channel_permissions'),
 ('channel_reads'),
 ('channel_runs'),
 ('channels'),
 ('company_fallback_models'),
 ('company_profile_keepers'),
 ('company_provider_models'),
 ('conversation_attachments'),
 ('conversation_messages'),
 ('conversation_notes'),
 ('conversation_queued_turns'),
 ('conversation_run_ends'),
 ('conversation_run_notes'),
 ('conversation_run_ran_out'),
 ('conversation_run_reservations'),
 ('conversation_run_resets'),
 ('good_morning_results'),
 ('good_mornings'),
 ('invitation_agent_access'),
 ('lead_agent_requests'),
 ('lead_agent_temperaments'),
 ('lead_made_agents'),
 ('note_runs'),
 ('provider_names'),
 ('reply_cards'),
 ('role_permissions'),
 ('routine_results'),
 ('routine_runs_open'),
 ('stopped_runs'),
 ('work_activity'),
 ('work_assignees'),
 ('work_attachments'),
 ('work_card_labels'),
 ('work_card_moves'),
 ('work_card_visits'),
 ('work_cards'),
 ('work_checklist'),
 ('work_comments'),
 ('work_creatives'),
 ('work_labels'),
 ('work_projects'),
 ('work_stages'),
 ('work_versions');
create function pg_temp.off_rows(t text) returns bigint language plpgsql as $$
declare n bigint; begin execute format('select count(*) from public.%I',t) into n; return n; end $$;
create temporary table off_before as select name, pg_temp.off_rows(name) as rows from off_tables;
grant select on off_tables, off_before to authenticated, service_role;

-- First run makes the first Company and its Owner.
set local role service_role;
select lives_ok($$select public.complete_setup('90000000-0000-0000-0000-000000000109','First Owner','Setup Co','en')$$,
 'first run makes a Company and its Owner');
-- Company add and the Owner link's claim make a Company on a free Engine with an existing Owner.
select lives_ok($$select public.create_company_with_owner('e1091000-0000-4000-8000-000000000002','Made Co','90000000-0000-0000-0000-000000000109',null,null,'made-co')$$,
 'company add makes a Company with an existing Person as its Owner');
reset role;

-- A Person of another Company the Administrator owns, added by the Administrator.
insert into public.people(id,name) values ('90000000-0000-0000-0000-000000000110','Second Person');
insert into public.members(company_id,person_id,role)
 select id,'90000000-0000-0000-0000-000000000110','contributor' from public.companies where name='Setup Co';
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','90000000-0000-0000-0000-000000000109',true);
select lives_ok($$select public.add_company_member((select id from public.companies where slug='made-co'),
 '90000000-0000-0000-0000-000000000110','viewer','{}')$$,'adding a Member writes the Member and nothing else');
reset role;

-- An Invite link and an Owner link, claimed by the server with no person signed in.
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{}',true);
insert into public.company_links(company_id,kind,secret_hash,label,role,ends_at)
 select id,'invite',repeat('ab',32),'Invited Person','contributor',now()+interval '7 days' from public.companies where slug='made-co';
insert into public.company_owner_links(engine_id,company_name,secret_hash) values
 ('e1091000-0000-4000-8000-000000000003','Link Co',repeat('cd',32));
set local role service_role;
select lives_ok($$select public.claim_invite_link(repeat('ab',32),'90000000-0000-0000-0000-000000000111','Invited Person','ar')$$,
 'an Invite link makes its Member');
select lives_ok($$select public.claim_company_owner_link(repeat('cd',32),'90000000-0000-0000-0000-000000000112','Link Owner','en')$$,
 'an Owner link makes its Company and Owner');
reset role;

select is_empty($$select o.name from off_tables o join off_before b using(name) where pg_temp.off_rows(o.name)<>b.rows$$,
 'making a Company, adding a Member and claiming both links write no row in any switched-off table');
select * from finish();
rollback;
