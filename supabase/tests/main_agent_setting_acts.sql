begin;
create extension if not exists pgtap with schema extensions;
select plan(14);
-- #1134: an act the main Agent's team tools carried out becomes one row of the Activity log with an Administrator as the
-- actor, written once by the plugin's own id for it. RS Learning's Owner (…01) and Manager (…02).
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('b1340000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Writer','Writes.',false,'ag-b1340000000000000000000000000001');

set local role service_role;
select is(public.record_main_agent_setting('10000000-0000-0000-0000-000000000001','0123456789abcdef0123456789abcdef',
 '20000000-0000-0000-0000-000000000001','b1340000-0000-0000-0000-000000000001','agent.reasoning_effort','"low"'::jsonb,'"high"'::jsonb),
 true,'the Administrator''s act writes one row');
reset role;
select is((select row(actor_id,actor_kind,action,agent_id,details->>'setting',details->>'old',details->>'new')::text
 from public.company_log where company_id='10000000-0000-0000-0000-000000000001' and details->>'act'='0123456789abcdef0123456789abcdef'),
 row('20000000-0000-0000-0000-000000000001'::uuid,'person','agent_setting_changed','b1340000-0000-0000-0000-000000000001'::uuid,
  'agent.reasoning_effort','low','high')::text,'with the Administrator, the Agent, the setting and both values');
select is((select actor_name from public.company_log where details->>'act'='0123456789abcdef0123456789abcdef'),
 (select name from public.people where id='20000000-0000-0000-0000-000000000001'),'named as the Administrator');
set local role service_role;
select is(public.record_main_agent_setting('10000000-0000-0000-0000-000000000001','0123456789abcdef0123456789abcdef',
 '20000000-0000-0000-0000-000000000001','b1340000-0000-0000-0000-000000000001','agent.reasoning_effort','"low"'::jsonb,'"high"'::jsonb),
 false,'the same act read again writes nothing');
select throws_ok($$select public.record_main_agent_setting('10000000-0000-0000-0000-000000000001','1123456789abcdef0123456789abcdef',
 '20000000-0000-0000-0000-000000000002','b1340000-0000-0000-0000-000000000001','model',null,'"anthropic/claude"'::jsonb)$$,
 '42501','settingNotAllowed','a Manager is not an Administrator and writes nothing');
select throws_ok($$select public.record_main_agent_setting('10000000-0000-0000-0000-000000000001','2123456789abcdef0123456789abcdef',
 '20000000-0000-0000-0000-000000000001','b1340000-0000-0000-0000-000000000009','model',null,'"anthropic/claude"'::jsonb)$$,
 'P0002','settingAgentUnknown','an Agent of another Company writes nothing');
select is(public.record_main_agent_setting('10000000-0000-0000-0000-000000000001','3123456789abcdef0123456789abcdef',
 '20000000-0000-0000-0000-000000000001','b1340000-0000-0000-0000-000000000001','model',null,'"sk-abcdefghijklmnopqrstuvwx"'::jsonb),
 true,'an act whose value looks like a credential is recorded, as it already happened');
reset role;
select is((select row(details ? 'old',details ? 'new',(details->>'withheld_new')::boolean)::text from public.company_log where details->>'act'='3123456789abcdef0123456789abcdef'),
 row(false,false,true)::text,'with the value kept out of the row and marked withheld');
set local role service_role;
select is(public.record_main_agent_setting('10000000-0000-0000-0000-000000000001','4123456789abcdef0123456789abcdef',
 '20000000-0000-0000-0000-000000000001','b1340000-0000-0000-0000-000000000001','instructions',null,null,'instructions'),
 true,'an instruction edit is one row');
reset role;
select is((select count(*)::int from public.company_log where details->>'act'='0123456789abcdef0123456789abcdef'),1,'and is in the log once');
select is((select row(details->>'field',details ? 'old',details ? 'new')::text from public.company_log
 where details->>'act'='4123456789abcdef0123456789abcdef'),row('instructions',false,false)::text,'with the field and no text of it');
-- The Administrator stopped being one before gtmworks read the act: the act's own time still names the role they held.
update public.members set removed_at=now() where company_id='10000000-0000-0000-0000-000000000001'
 and person_id='20000000-0000-0000-0000-000000000001';
set local role service_role;
select is(public.record_main_agent_setting('10000000-0000-0000-0000-000000000001','5123456789abcdef0123456789abcdef',
 '20000000-0000-0000-0000-000000000001','b1340000-0000-0000-0000-000000000001','model',null,'"anthropic/claude"'::jsonb,null,
 extract(epoch from now()-interval '1 hour')),true,'an act asked before the Administrator stopped being one is still logged');
reset role;
select ok(to_regclass('public.company_log_agent_act') is not null,'the act lookup is indexed');
select ok(not has_function_privilege('authenticated','public.record_main_agent_setting(uuid,text,uuid,uuid,text,jsonb,jsonb,text,double precision)','execute')
 and not has_function_privilege('anon','public.record_main_agent_setting(uuid,text,uuid,uuid,text,jsonb,jsonb,text,double precision)','execute'),
 'no signed-in or signed-out caller writes one');
select * from finish();
rollback;
