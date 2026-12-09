begin;
create extension if not exists pgtap with schema extensions;
select plan(9);
-- #1547: a Routine the main Agent sent to an Agent's team chat becomes Settings' own routine_team_chat_on row of the
-- Activity log, after its routine_created row, with the Administrator whose session asked as the actor, written once by
-- the plugin's own id for it. RS Learning's Owner (…01) and Manager (…02).
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('b1547000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Reels Ideas','Writes reel ideas.',false,'ag-b1547000000000000000000000000001'),
 ('b1547000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',gen_random_uuid(),'Other Ideas','Writes elsewhere.',false,'ag-b1547000000000000000000000000002');

set local role service_role;
select is(public.record_main_agent_routine('10000000-0000-0000-0000-000000000001','0123456789abcdef0123456789a01547',
 '20000000-0000-0000-0000-000000000001','b1547000-0000-0000-0000-000000000001','Reels ideas','0 10 * * 2',
 extract(epoch from now())),true,'the Routine made is its routine_created row');
select is(public.record_main_agent_routine_team_chat('10000000-0000-0000-0000-000000000001','0123456789abcdef0123456789a11547',
 '20000000-0000-0000-0000-000000000001','b1547000-0000-0000-0000-000000000001','Reels ideas',extract(epoch from now())),
 true,'its delivery to the team chat writes one more row');
reset role;
select is((select row(actor_id,actor_kind,action,subject,agent_id,details->>'agent_name',details->>'routine',source)::text
 from public.company_log where company_id='10000000-0000-0000-0000-000000000001' and details->>'act'='0123456789abcdef0123456789a11547'),
 row('20000000-0000-0000-0000-000000000001'::uuid,'person','routine_team_chat_on','agent','b1547000-0000-0000-0000-000000000001'::uuid,
  'Reels Ideas','Reels ideas','hermes_agent_audit')::text,
 'as the row Settings'' switch writes: the Administrator, the Agent and the Routine');
set local role service_role;
select is(public.record_main_agent_routine_team_chat('10000000-0000-0000-0000-000000000001','0123456789abcdef0123456789a11547',
 '20000000-0000-0000-0000-000000000001','b1547000-0000-0000-0000-000000000001','Reels ideas',extract(epoch from now())),
 false,'the same act read again writes nothing');
select throws_ok($$select public.record_main_agent_routine_team_chat('10000000-0000-0000-0000-000000000001','1123456789abcdef0123456789a11547',
 '20000000-0000-0000-0000-000000000002','b1547000-0000-0000-0000-000000000001','Reels ideas',extract(epoch from now()))$$,
 '42501','routineNotAllowed','a Manager is not an Administrator and writes nothing');
select throws_ok($$select public.record_main_agent_routine_team_chat('10000000-0000-0000-0000-000000000001','2123456789abcdef0123456789a11547',
 '20000000-0000-0000-0000-000000000001','b1547000-0000-0000-0000-000000000002','Reels ideas',extract(epoch from now()))$$,
 'P0002','routineAgentUnknown','an Agent of another Company writes nothing');
select is(public.record_main_agent_routine_team_chat('10000000-0000-0000-0000-000000000001','3123456789abcdef0123456789a11547',
 '20000000-0000-0000-0000-000000000001','b1547000-0000-0000-0000-000000000001','sk-abcdefghijklmnopqrstuvwx',extract(epoch from now())),
 true,'an act whose name looks like a credential is recorded, as it already happened');
reset role;
select is((select row(details ? 'routine',(details->>'withheld')::boolean)::text from public.company_log where details->>'act'='3123456789abcdef0123456789a11547'),
 row(false,true)::text,'with the name kept out of the row and marked withheld');
set local role service_role;
reset role;
select ok(not has_function_privilege('authenticated','public.record_main_agent_routine_team_chat(uuid,text,uuid,uuid,text,double precision)','execute')
 and not has_function_privilege('anon','public.record_main_agent_routine_team_chat(uuid,text,uuid,uuid,text,double precision)','execute'),
 'no signed-in or signed-out caller writes one');
select * from finish();
rollback;
