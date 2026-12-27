begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
-- #5424: what the main Agent set, changed or took off for an Administrator, that a Routine starts after others, becomes one row of
-- the Activity log with that Administrator as the actor, written once by the plugin's own id for it.
-- RS Learning's Owner (…01) and Manager (…02).
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('b5424000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Weekly Reporter',false,'ag-b5424000000000000000000000000001'),
 ('b5424000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001',gen_random_uuid(),'Lead',true,'co-10000000000000000000000000000001'),
 -- An Agent of R&S Consultations, another Company: real, so the refusal below is the Company boundary, not a missing row.
 ('b5424000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',gen_random_uuid(),'Other Reporter',false,'ag-b5424000000000000000000000000002');
create function pg_temp.act(id text, actor text, agent uuid, routine text default 'Daily plan', routine_id text default 'aabbccddeeff', did text default 'set') returns boolean language sql as
 $$select public.record_main_agent_routine_after('10000000-0000-0000-0000-000000000001',id||'123456789abcdef0123456789ab5424',('20000000-0000-0000-0000-0000000000'||actor)::uuid,agent,routine,routine_id,did,extract(epoch from now()))$$;
grant execute on function pg_temp.act(text,text,uuid,text,text,text) to service_role;

set local role service_role;
select is(pg_temp.act('0','01','b5424000-0000-0000-0000-000000000001'),true,'the Administrator''s act writes one row');
select is(pg_temp.act('0','01','b5424000-0000-0000-0000-000000000001'),false,'the same act read again writes nothing');
select is(pg_temp.act('1','01','b5424000-0000-0000-0000-000000000001',did=>'removed'),true,'taking it off writes another');
select is(pg_temp.act('2','01',null),true,'and so does one of the main Agent''s own Routines');
select throws_ok($$select pg_temp.act('3','02','b5424000-0000-0000-0000-000000000001')$$,'42501','routineNotAllowed','a Manager is not an Administrator and writes nothing');
select throws_ok($$select pg_temp.act('4','01','b5424000-0000-0000-0000-000000000002')$$,'P0002','routineAgentUnknown','an Agent of another Company writes nothing');
select throws_ok($$select pg_temp.act('5','01','b5424000-0000-0000-0000-000000000001',did=>'broke')$$,'22023','routineInvalid','an act of another kind is refused');
select throws_ok($$select pg_temp.act('6','01','b5424000-0000-0000-0000-000000000001',routine_id=>'../x')$$,'22023','routineInvalid','an id the Engine would not write is refused');
select is(pg_temp.act('7','01','b5424000-0000-0000-0000-000000000001',routine=>'sk-abcdefghijklmnopqrstuvwx'),true,'an act whose name looks like a credential is recorded, as it already happened');
reset role;
select is((select array_agg(row(actor_id,actor_kind,action,subject,details->>'agent_name',details->>'routine',details->>'routine_id',source)::text order by id) from public.company_log
  where details->>'act' in ('0123456789abcdef0123456789ab5424','1123456789abcdef0123456789ab5424')),
 array[row('20000000-0000-0000-0000-000000000001'::uuid,'person','routine_after_set','agent','Weekly Reporter','Daily plan','aabbccddeeff','hermes_agent_audit')::text,
  row('20000000-0000-0000-0000-000000000001'::uuid,'person','routine_after_removed','agent','Weekly Reporter','Daily plan','aabbccddeeff','hermes_agent_audit')::text],
 'each is one row: the Administrator, the Agent, the Routine and what was done');
select is((select row(details ? 'routine',(details->>'withheld')::boolean)::text from public.company_log where details->>'act'='7123456789abcdef0123456789ab5424'),
 row(false,true)::text,'with such a name kept out of the row and marked withheld');
select ok(not has_function_privilege('authenticated','public.record_main_agent_routine_after(uuid,text,uuid,uuid,text,text,text,double precision)','execute')
 and not has_function_privilege('anon','public.record_main_agent_routine_after(uuid,text,uuid,uuid,text,text,text,double precision)','execute'),
 'no signed-in or signed-out caller writes one');
select * from finish();
rollback;
