begin;
create extension if not exists pgtap with schema extensions;
select plan(7);
-- #1030: the first start after the update turns Good morning's team chat switch on once for each Company there was at
-- the update. The worker lists each Company still to switch with its main Agent on its own profile, records each once,
-- and a Company with no row (made after the update) is never listed. The running Routines read every Agent on a profile
-- of its own. RS Learning is seeded after the migrations, so its row is added here as the update would have made it.
set local session_replication_role=replica;
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('e1000000-0000-0000-0000-000000001030','10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000001030','Mona','Marketing',false,'ag-e1000000000000000000000000001030');
update public.hermes_agents set is_default=false where company_id='10000000-0000-0000-0000-000000000001' and id<>'e1000000-0000-0000-0000-000000001030';
update public.hermes_agents set is_default=true where id='e1000000-0000-0000-0000-000000001030';
set local session_replication_role=origin;
delete from public.good_morning_switches;
insert into public.good_morning_switches(company_id) values ('10000000-0000-0000-0000-000000000001');

select is((select jsonb_agg(jsonb_build_array(company_id,agent_id,profile,name,speciality)) from public.good_morning_switch_work()),
 jsonb_build_array(jsonb_build_array('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001030','ag-e1000000000000000000000000001030','Mona','Marketing')),
 'the Company with its main Agent, on its own profile, is listed to switch');
select ok(public.record_good_morning_switch('10000000-0000-0000-0000-000000000001'),'its switch is recorded once');
select ok(not public.record_good_morning_switch('10000000-0000-0000-0000-000000000001'),'and not twice');
select is((select count(*)::int from public.good_morning_switch_work()),0,'a recorded Company is not listed again');
select ok(not public.record_good_morning_switch(gen_random_uuid()),'a Company with no row records nothing');
select ok(exists(select 1 from public.routine_agents() r where r.agent_id='e1000000-0000-0000-0000-000000001030' and r.profile='ag-e1000000000000000000000000001030'),
 'the running Routines list every Agent on a profile of its own');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select * from public.good_morning_switch_work()$$,'42501',null,'a signed-in person cannot list the switches');
reset role;
select * from finish();
rollback;
