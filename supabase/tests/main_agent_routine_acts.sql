begin;
create extension if not exists pgtap with schema extensions;
select plan(11);
-- #1352: a Routine the main Agent put on another Agent of the team becomes Settings' own routine_created row of the
-- Activity log, with the Administrator whose session asked as the actor, written once by the plugin's own id for it.
-- RS Learning's Owner (…01) and Manager (…02).
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('b1352000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Weekly Reporter','Writes the weekly report.',false,'ag-b1352000000000000000000000000001'),
 -- An Agent of R&S Consultations, another Company: real, so the refusal below is the Company boundary, not a missing row.
 ('b1352000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',gen_random_uuid(),'Other Reporter','Writes elsewhere.',false,'ag-b1352000000000000000000000000002');

set local role service_role;
select is(public.record_main_agent_routine('10000000-0000-0000-0000-000000000001','0123456789abcdef0123456789ab1352',
 '20000000-0000-0000-0000-000000000001','b1352000-0000-0000-0000-000000000001','Weekly marketing report','0 9 * * 4',
 extract(epoch from now())),true,'the Administrator''s act writes one row');
reset role;
select is((select row(actor_id,actor_kind,action,subject,agent_id,details->>'agent_name',details->>'routine',details->>'schedule',source)::text
 from public.company_log where company_id='10000000-0000-0000-0000-000000000001' and details->>'act'='0123456789abcdef0123456789ab1352'),
 row('20000000-0000-0000-0000-000000000001'::uuid,'person','routine_created','agent','b1352000-0000-0000-0000-000000000001'::uuid,
  'Weekly Reporter','Weekly marketing report','0 9 * * 4','hermes_agent_audit')::text,
 'as Settings'' routine_created row: the Administrator, the Agent, the Routine and its schedule');
select is((select actor_name from public.company_log where details->>'act'='0123456789abcdef0123456789ab1352'),
 (select name from public.people where id='20000000-0000-0000-0000-000000000001'),'named as the Administrator who asked');
set local role service_role;
select is(public.record_main_agent_routine('10000000-0000-0000-0000-000000000001','0123456789abcdef0123456789ab1352',
 '20000000-0000-0000-0000-000000000001','b1352000-0000-0000-0000-000000000001','Weekly marketing report','0 9 * * 4',
 extract(epoch from now())),false,'the same act read again writes nothing');
select throws_ok($$select public.record_main_agent_routine('10000000-0000-0000-0000-000000000001','1123456789abcdef0123456789ab1352',
 '20000000-0000-0000-0000-000000000002','b1352000-0000-0000-0000-000000000001','Weekly marketing report','0 9 * * 4',extract(epoch from now()))$$,
 '42501','routineNotAllowed','a Manager is not an Administrator and writes nothing');
select throws_ok($$select public.record_main_agent_routine('10000000-0000-0000-0000-000000000001','2123456789abcdef0123456789ab1352',
 '20000000-0000-0000-0000-000000000001','b1352000-0000-0000-0000-000000000002','Weekly marketing report','0 9 * * 4',extract(epoch from now()))$$,
 'P0002','routineAgentUnknown','an Agent of another Company writes nothing');
select throws_ok($$select public.record_main_agent_routine('10000000-0000-0000-0000-000000000001','3123456789abcdef0123456789ab1352',
 '20000000-0000-0000-0000-000000000001','b1352000-0000-0000-0000-000000000001','Weekly','every thursday',extract(epoch from now()))$$,
 '22023','routineInvalid','a schedule Settings would not write is refused');
select is(public.record_main_agent_routine('10000000-0000-0000-0000-000000000001','4123456789abcdef0123456789ab1352',
 '20000000-0000-0000-0000-000000000001','b1352000-0000-0000-0000-000000000001','sk-abcdefghijklmnopqrstuvwx','0 9 * * 4',extract(epoch from now())),true,
 'an act whose name looks like a credential is recorded, as it already happened');
reset role;
select is((select row(details ? 'routine',(details->>'withheld')::boolean)::text from public.company_log where details->>'act'='4123456789abcdef0123456789ab1352'),
 row(false,true)::text,'with the name kept out of the row and marked withheld');
set local role service_role;
reset role;
select is((select count(*)::int from public.company_log where details->>'act'='0123456789abcdef0123456789ab1352'),1,'and is in the log once');
select ok(not has_function_privilege('authenticated','public.record_main_agent_routine(uuid,text,uuid,uuid,text,text,double precision)','execute')
 and not has_function_privilege('anon','public.record_main_agent_routine(uuid,text,uuid,uuid,text,text,double precision)','execute'),
 'no signed-in or signed-out caller writes one');
select * from finish();
rollback;
