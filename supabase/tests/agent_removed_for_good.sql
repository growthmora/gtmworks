begin;
create extension if not exists pgtap with schema extensions;
select plan(16);
-- #1099 (spec #1089): removing an Agent removes it for good. The server asks agent_to_remove which profile the Engine
-- deletes, with the removal's own refusals, before the Engine is asked anything; once the Engine let it go,
-- remove_agent_for_good removes the Agent's row and every Conversation with it in one call. The Activity log keeps its
-- entry and the Agent's Look keeps its name. No removal keeps its profile on the switched-off record.
-- RS Learning (1): Lead, its main Agent on the Company's own profile, and Writer on its own profile. The Owner is …01,
-- the Manager …02.
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('10990000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-0000000000c1','Lead','General',true,'co-10000000000000000000000000000001'),
 ('10990000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-0000000000c2','Writer','Blog',false,'ag-10990000000000000000000000000002');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values
 ('c1099000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-000000000002','Writer'),
 ('c1099000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','10990000-0000-0000-0000-000000000002','Writer'),
 ('c1099000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-000000000001','Lead');

set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.agent_to_remove('10000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-000000000002')$$,'42501','hermesNotAllowed',
 'a Manager is not asked which profile goes');
select throws_ok($$select public.remove_agent_for_good('10000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-000000000002')$$,'42501','hermesNotAllowed',
 'nor removes the Agent');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.agent_to_remove('10000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-000000000001')$$,'P0001','hermesMainAgent',
 'the main Agent is refused before the Engine is asked');
select throws_ok($$select public.remove_agent_for_good('10000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-000000000001')$$,'P0001','hermesMainAgent',
 'and is never removed');
select throws_ok($$select public.agent_to_remove('10000000-0000-0000-0000-000000000002','10990000-0000-0000-0000-000000000002')$$,'P0002','hermesAgentNotFound',
 'an Agent named under another Company the Owner also owns is not found there');
select throws_ok($$select public.agent_to_remove('10000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-0000000000ff')$$,'P0002','hermesAgentNotFound',
 'and one that is not there is not found');
select is(public.agent_to_remove('10000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-000000000002'),'ag-10990000000000000000000000000002',
 'the Owner is told the Agent''s own profile');
select lives_ok($$select public.remove_agent_for_good('10000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-000000000002')$$,
 'the Owner removes the Agent');
reset role;
select is((select count(*)::int from public.hermes_agents where id='10990000-0000-0000-0000-000000000002'),0,'its row is gone');
select is((select count(*)::int from public.conversations where id in ('c1099000-0000-0000-0000-000000000001','c1099000-0000-0000-0000-000000000002')),0,
 'every Conversation with it is gone, whoever had it');
select is((select count(*)::int from public.conversations where id='c1099000-0000-0000-0000-000000000003'),1,'a Conversation with another Agent stays');
select is((select count(*)::int from public.company_log where agent_id='10990000-0000-0000-0000-000000000002' and action='agent_removed'),1,
 'the Activity log keeps its entry');
select is((select kept_name from public.agent_looks where agent_id='10990000-0000-0000-0000-000000000002'),'Writer','its Look keeps its name for history');
select is((select count(*)::int from public.agent_profile_leftovers where profile='ag-10990000000000000000000000000002'),0,'and no record keeps its profile');
set local role authenticated;
select throws_ok($$select public.remove_agent_for_good('10000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-000000000002')$$,'P0002','hermesAgentNotFound',
 'a second removal finds nothing');
reset role;
select is((select count(*)::int from pg_trigger where tgrelid='public.hermes_agents'::regclass and tgname='agent_profile_leftover'),0,'the kept-profile trigger is gone');
select * from finish();
rollback;
