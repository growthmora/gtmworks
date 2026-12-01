begin;
create extension if not exists pgtap with schema extensions;
select plan(19);
-- #885: an Owner's Conversation with the main Agent is the one a send names as an Owner's, for the main Agent's plugin;
-- the Agents the Engine made that gtmworks lacks are added by the server alone, with an automatic Look, a line in the
-- Activity log naming the Owner (or gtmworks, for one the slow check found), and the rule that picks who sees them.
-- RS Learning's Owner (…01), Manager (…02) and Contributor (…03).
insert into public.company_profiles(company_id,profile) values ('10000000-0000-0000-0000-000000000001','co-10000000000000000000000000000001')
 on conflict do nothing;
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('a8850000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Lead','General',true,'co-10000000000000000000000000000001'),
 ('a8850000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Faye','Writes the posts.',false,'co-10000000000000000000000000000001');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.start_engine_conversation('10000000-0000-0000-0000-000000000001','c8850000-0000-0000-0000-000000000001','a8850000-0000-0000-0000-000000000001','Make me an SEO agent')->'owner',
 'true'::jsonb,'an active Owner talking to the main Agent is named an Owner''s session');
select is(public.start_engine_conversation('10000000-0000-0000-0000-000000000001','c8850000-0000-0000-0000-000000000002','a8850000-0000-0000-0000-000000000002','Make me an SEO agent')->'owner',
 'false'::jsonb,'the same Owner talking to another Agent is not');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is(public.start_engine_conversation('10000000-0000-0000-0000-000000000001','c8850000-0000-0000-0000-000000000003','a8850000-0000-0000-0000-000000000001','Make me an SEO agent')->'owner',
 'false'::jsonb,'a Manager talking to the main Agent is not');
select throws_ok($$select public.adopt_engine_agents('10000000-0000-0000-0000-000000000001','[]'::jsonb,null)$$,'42501',null,'no browser adds an Agent the Engine made');
reset role;
select set_config('request.jwt.claim.sub','',true);

-- The Owner's ask: the Engine lists the profile the tool made, with the name and speciality it was given.
set local role service_role;
select is(public.adopt_engine_agents('10000000-0000-0000-0000-000000000001',
 '[{"profile":"ag-b8850000000000000000000000000001","name":"SEO","speciality":"Writes the blog for search."},{"profile":"co-10000000000000000000000000000001","name":"Lead"},{"profile":"ag-b8850000000000000000000000000009","name":"  "}]'::jsonb,
 '20000000-0000-0000-0000-000000000001'),array['b8850000-0000-0000-0000-000000000001']::uuid[],'the Agent the Engine made is added, and nothing that is not one');
reset role;
select is((select row(name,speciality,profile,requested_by,is_default)::text from public.hermes_agents where id='b8850000-0000-0000-0000-000000000001'),
 row('SEO','Writes the blog for search.','ag-b8850000000000000000000000000001','20000000-0000-0000-0000-000000000001'::uuid,false)::text,'with its name, its speciality, its own profile and the Owner who asked');
select is((select count(*)::int from public.agent_looks where agent_id='b8850000-0000-0000-0000-000000000001'),1,'it is given an automatic Look');
-- #1097: its profile is named in its row alone, with no second record.
select is((select public.agent_own_profile(a.company_id,a.id) from public.hermes_agents a where a.id='b8850000-0000-0000-0000-000000000001'),
 'ag-b8850000000000000000000000000001','and its own profile is read from its row');
select is((select count(*)::int from public.agent_profiles where agent_id='b8850000-0000-0000-0000-000000000001'),0,'with no second record of it');
select is((select row(actor_id,actor_kind,action,details->>'agent_name',details->>'job')::text from public.company_log where agent_id='b8850000-0000-0000-0000-000000000001'),
 row('20000000-0000-0000-0000-000000000001'::uuid,'person','agent_made_by_main','SEO','Writes the blog for search.')::text,'the Activity log says the Owner made it through the main Agent');
set local role service_role;
select is(public.adopt_engine_agents('10000000-0000-0000-0000-000000000001','[{"profile":"ag-b8850000000000000000000000000001","name":"SEO","speciality":"x"}]'::jsonb,
 '20000000-0000-0000-0000-000000000001'),'{}'::uuid[],'an Agent already listed is not added again');
reset role;
select is((select count(*)::int from public.company_log where agent_id='b8850000-0000-0000-0000-000000000001'),1,'and logged once');

-- Who sees it: every Owner, and a Member only once it is picked for them, as for any Agent.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select ok(exists(select 1 from public.company_app_agents('10000000-0000-0000-0000-000000000001') where agent='b8850000-0000-0000-0000-000000000001'),'the Owner sees it');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select ok(not exists(select 1 from public.company_app_agents('10000000-0000-0000-0000-000000000001') where agent='b8850000-0000-0000-0000-000000000001'),'a Contributor it is not picked for does not');
reset role;
insert into public.member_agent_access(company_id,person_id,agent_id) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','b8850000-0000-0000-0000-000000000001');
set local role authenticated;
select ok(exists(select 1 from public.company_app_agents('10000000-0000-0000-0000-000000000001') where agent='b8850000-0000-0000-0000-000000000001'),'and sees it once it is picked for them');
reset role;
select set_config('request.jwt.claim.sub','',true);

-- The slow check names no one, and a person who is not an active Owner is never named.
set local role service_role;
select is(public.adopt_engine_agents('10000000-0000-0000-0000-000000000001','[{"profile":"ag-b8850000000000000000000000000002","name":"Ads","speciality":""}]'::jsonb,null),
 array['b8850000-0000-0000-0000-000000000002']::uuid[],'one the slow check found is added');
select is(public.adopt_engine_agents('10000000-0000-0000-0000-000000000001','[{"profile":"ag-b8850000000000000000000000000003","name":"Leads","speciality":"Follows up leads."}]'::jsonb,
 '20000000-0000-0000-0000-000000000002'),array['b8850000-0000-0000-0000-000000000003']::uuid[],'one a Manager is named for is added too');
reset role;
select is((select string_agg(row(a.name,a.speciality,a.requested_by,g.actor_kind,g.action)::text,' ' order by a.name) from public.hermes_agents a join public.company_log g on g.agent_id=a.id
 where a.id in ('b8850000-0000-0000-0000-000000000002','b8850000-0000-0000-0000-000000000003')),
 row('Ads','Ads',null::uuid,'system','agent_found')::text||' '||row('Leads','Follows up leads.',null::uuid,'system','agent_found')::text,
 'both say gtmworks added them, with no requester; one with no speciality is known by its name');

-- An Agent removed from gtmworks is not brought back by a profile the Engine keeps.
select public.log_agent_event('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001',null,'b8850000-0000-0000-0000-000000000002','REMOVE_HERMES_AGENT','{}');
delete from public.hermes_agents where id='b8850000-0000-0000-0000-000000000002';
delete from public.agent_profile_leftovers where profile='ag-b8850000000000000000000000000002';
set local role service_role;
select is(public.adopt_engine_agents('10000000-0000-0000-0000-000000000001','[{"profile":"ag-b8850000000000000000000000000002","name":"Ads","speciality":"Ads"}]'::jsonb,null),
 '{}'::uuid[],'a removed Agent stays removed');
reset role;

select * from finish();
rollback;
