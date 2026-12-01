begin;
create extension if not exists pgtap with schema extensions;
select plan(14);
-- #1136: the main Agent removed an Agent for an Administrator; the plugin deleted its profile and kept the act. gtmworks
-- reads it and this one call removes the Agent's row and its Conversations, as Settings' removal does, and writes the
-- Activity log row with the Administrator as the actor, once by the plugin's own id. RS Learning's Owner (…01) and
-- Manager (…02).
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('b1360000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Analyst','Analyses.',false,'ag-b1360000000000000000000000000001'),
 ('b1360000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Scout','Scouts.',false,'ag-b1360000000000000000000000000002'),
 ('b1360000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Lead','Leads.',true,'co-10000000000000000000000000000001');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values
 ('b1360000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','b1360000-0000-0000-0000-000000000001','Analyst'),
 ('b1360000-0000-0000-0000-0000000000c2','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','b1360000-0000-0000-0000-000000000001','Analyst');

set local role service_role;
select is(public.record_main_agent_removal('10000000-0000-0000-0000-000000000001','0123456789abcdef0123456789abcd01',
 '20000000-0000-0000-0000-000000000001','b1360000-0000-0000-0000-000000000001','Analyst',extract(epoch from now())::double precision),
 true,'the Administrator''s removal is carried out');
reset role;
select is((select count(*)::int from public.hermes_agents where id='b1360000-0000-0000-0000-000000000001'),0,'the Agent leaves the Agents list and the sidebar');
select is((select count(*)::int from public.conversations where agent_id='b1360000-0000-0000-0000-000000000001'),0,'and every Conversations list');
select is((select row(actor_id,actor_kind,action,agent_id,details->>'agent_name')::text
 from public.company_log where company_id='10000000-0000-0000-0000-000000000001' and details->>'act'='0123456789abcdef0123456789abcd01'),
 row('20000000-0000-0000-0000-000000000001'::uuid,'person','agent_removed','b1360000-0000-0000-0000-000000000001'::uuid,'Analyst')::text,
 'the Activity log has the removal with the Administrator and the Agent''s name');
select is((select actor_name from public.company_log where details->>'act'='0123456789abcdef0123456789abcd01'),
 (select name from public.people where id='20000000-0000-0000-0000-000000000001'),'named as the Administrator');
select ok(not exists(select 1 from public.agent_looks where agent_id='b1360000-0000-0000-0000-000000000001' and kept_name is distinct from 'Analyst'),
 'its Look keeps its name, so history still draws its name and face');
set local role service_role;
select is(public.record_main_agent_removal('10000000-0000-0000-0000-000000000001','0123456789abcdef0123456789abcd01',
 '20000000-0000-0000-0000-000000000001','b1360000-0000-0000-0000-000000000001','Analyst',extract(epoch from now())::double precision),
 false,'the same act read again removes and writes nothing');
reset role;
select is((select count(*)::int from public.company_log where details->>'act'='0123456789abcdef0123456789abcd01'),1,'and is in the log once');
set local role service_role;
select throws_ok($$select public.record_main_agent_removal('10000000-0000-0000-0000-000000000001','1123456789abcdef0123456789abcd01',
 '20000000-0000-0000-0000-000000000002','b1360000-0000-0000-0000-000000000002','Scout',extract(epoch from now())::double precision)$$,
 '42501','removalNotAllowed','a Manager is not an Administrator and removes nothing');
select throws_ok($$select public.record_main_agent_removal('10000000-0000-0000-0000-000000000001','2123456789abcdef0123456789abcd01',
 '20000000-0000-0000-0000-000000000001','b1360000-0000-0000-0000-000000000003','Lead',
 extract(epoch from now())::double precision)$$,'P0001','hermesMainAgent','the main Agent is never removed');
-- An Agent the main Agent made and removed before gtmworks added its row: the removal is still in the log, by its name.
select is(public.record_main_agent_removal('10000000-0000-0000-0000-000000000001','3123456789abcdef0123456789abcd01',
 '20000000-0000-0000-0000-000000000001','b1360000-0000-0000-0000-000000000009','Brief',extract(epoch from now())::double precision),
 true,'an Agent never listed is logged by the name the act kept');
reset role;
select is((select details->>'agent_name' from public.company_log where details->>'act'='3123456789abcdef0123456789abcd01'),'Brief','with that name');
select is((select count(*)::int from public.hermes_agents where id='b1360000-0000-0000-0000-000000000002'),1,'a refused removal leaves the Agent');
select ok(not has_function_privilege('authenticated','public.record_main_agent_removal(uuid,text,uuid,uuid,text,double precision)','execute')
 and not has_function_privilege('anon','public.record_main_agent_removal(uuid,text,uuid,uuid,text,double precision)','execute'),
 'no signed-in or signed-out caller removes one');
select * from finish();
rollback;
