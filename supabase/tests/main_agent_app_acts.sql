begin;
create extension if not exists pgtap with schema extensions;
select plan(9);
-- #1135: an App the main Agent gave another Agent becomes one app_connected row of the Activity log with an Administrator
-- as the actor, written once by the plugin's own id for it. RS Learning's Owner (…01) and Manager (…02).
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('b1350000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Analyst','Analyses.',false,'ag-b1350000000000000000000000000001');

set local role service_role;
select is(public.record_main_agent_app('10000000-0000-0000-0000-000000000001','0123456789abcdef0123456789abc135',
 '20000000-0000-0000-0000-000000000001','b1350000-0000-0000-0000-000000000001','klaviyo',false),
 true,'the Administrator''s gift writes one row');
select is(public.record_main_agent_app('10000000-0000-0000-0000-000000000001','1123456789abcdef0123456789abc135',
 '20000000-0000-0000-0000-000000000001','b1350000-0000-0000-0000-000000000001','meta-ads',true),
 true,'and an App waiting for a sign-in writes one too');
reset role;
select is((select row(actor_id,actor_kind,subject,action,agent_id,details->>'app',details->>'agent_name',details->>'given',details ? 'waiting')::text
 from public.company_log where details->>'act'='0123456789abcdef0123456789abc135'),
 row('20000000-0000-0000-0000-000000000001'::uuid,'person','company','app_connected','b1350000-0000-0000-0000-000000000001'::uuid,
  'klaviyo','Analyst','true',false)::text,'an App connected for the Analyst by the Administrator, marked as given');
select is((select details->>'waiting' from public.company_log where details->>'act'='1123456789abcdef0123456789abc135'),'true',
 'the browser sign-in is marked as waiting');
select is((select actor_name from public.company_log where details->>'act'='0123456789abcdef0123456789abc135'),
 (select name from public.people where id='20000000-0000-0000-0000-000000000001'),'named as the Administrator');
set local role service_role;
select is(public.record_main_agent_app('10000000-0000-0000-0000-000000000001','0123456789abcdef0123456789abc135',
 '20000000-0000-0000-0000-000000000001','b1350000-0000-0000-0000-000000000001','klaviyo',false),
 false,'the same act read again writes nothing');
select throws_ok($$select public.record_main_agent_app('10000000-0000-0000-0000-000000000001','2123456789abcdef0123456789abc135',
 '20000000-0000-0000-0000-000000000002','b1350000-0000-0000-0000-000000000001','klaviyo',false)$$,
 '42501','appsNotAllowed','a Manager is not an Administrator and writes nothing');
select throws_ok($$select public.record_main_agent_app('10000000-0000-0000-0000-000000000001','3123456789abcdef0123456789abc135',
 '20000000-0000-0000-0000-000000000001','b1350000-0000-0000-0000-000000000009','klaviyo',false)$$,
 'P0002','appsAgentUnknown','an Agent of another Company writes nothing');
reset role;
select ok(not has_function_privilege('authenticated','public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision)','execute')
 and not has_function_privilege('anon','public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision)','execute'),
 'no signed-in or signed-out caller writes one');
select * from finish();
rollback;
