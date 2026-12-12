begin;
create extension if not exists pgtap with schema extensions;
select plan(13);
-- #1135: an App the main Agent gave another Agent becomes one app_connected row of the Activity log with an Administrator
-- as the actor, written once by the plugin's own id for it. RS Learning's Owner (…01) and Manager (…02).
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('b1350000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Analyst',false,'ag-b1350000000000000000000000000001');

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
-- #2593: an App the main Agent gave the Agent as it made it says so, naming the main Agent as it is called then; the
-- person who asked for the Agent stays the row's actor. A give asked for by name (above) carries no such mark.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('b2593000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Lead Desk',true,public.company_engine_profile('10000000-0000-0000-0000-000000000001'));
set local role service_role;
select is(public.record_main_agent_app('10000000-0000-0000-0000-000000000001','4123456789abcdef0123456789abc135',
 '20000000-0000-0000-0000-000000000001','b1350000-0000-0000-0000-000000000001','odoo',false,null,true),
 true,'the main Agent''s automatic give writes one row');
reset role;
select is((select row(actor_id,action,details->>'given',details->>'made',details->>'main_name')::text
 from public.company_log where details->>'act'='4123456789abcdef0123456789abc135'),
 row('20000000-0000-0000-0000-000000000001'::uuid,'app_connected','true','true',
  'Lead Desk')::text,
 'marked as made by the main Agent, named, at the request of the person who asked for the Agent');
-- A main Agent stored with a name that looks like a secret (#2297) is not named in the row; the page says "the main Agent".
update public.hermes_agents set name='Desk password: hunter2hunter2' where id='b2593000-0000-0000-0000-000000000001';
set local role service_role;
select public.record_main_agent_app('10000000-0000-0000-0000-000000000001','5123456789abcdef0123456789abc135',
 '20000000-0000-0000-0000-000000000001','b1350000-0000-0000-0000-000000000001','notion',false,null,true);
reset role;
select is((select details-'act' from public.company_log where details->>'act'='5123456789abcdef0123456789abc135'),
 jsonb_build_object('app','notion','agent_name','Analyst','given',true,'made',true),
 'a main Agent stored with a secret-like name is not named');
select ok(not exists(select 1 from public.company_log where details->>'act' in ('0123456789abcdef0123456789abc135','1123456789abcdef0123456789abc135') and details ? 'made'),
 'a give asked for by name is not marked made');
select ok(not has_function_privilege('authenticated','public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision)','execute')
 and not has_function_privilege('anon','public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision)','execute')
 and not has_function_privilege('authenticated','public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision,boolean)','execute')
 and not has_function_privilege('anon','public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision,boolean)','execute'),
 'no signed-in or signed-out caller writes one');
select * from finish();
rollback;
