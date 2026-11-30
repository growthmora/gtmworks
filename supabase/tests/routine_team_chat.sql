begin;
create extension if not exists pgtap with schema extensions;
select plan(6);
-- #1029: a Routine's "send the result to the team chat" switch is turned by an active Owner or Manager only, as every
-- Routine change is, and each turn is one row of the Company log naming the Routine and no schedule. RS Learning: 1
-- Owner, 2 Manager, 3 Contributor. The setting itself is the Engine's: no table keeps it.
insert into public.agent_profiles(agent_id,company_id) values ('e1000000-0000-0000-0000-000000001029','10000000-0000-0000-0000-000000000001');
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values('e1000000-0000-0000-0000-000000001029','10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000001029','Ads','Meta ads',false,'ag-e1000000000000000000000000001029');

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select lives_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001029','routine_team_chat_on','Ads summary',null,'7a000000-0000-0000-0000-000000001029')$$,'a Manager turns the switch on, and it is logged');
select lives_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001029','routine_team_chat_off','Ads summary',null,'7a000000-0000-0000-0000-000000001030')$$,'and off again');
select throws_ok($$select public.check_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001029','routine_team_chat_on','Ads summary','0 9 * * *')$$,'22023','routineInvalid','the switch carries no schedule');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select throws_ok($$select public.check_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001029','routine_team_chat_on','Ads summary',null)$$,'42501','routineNotAllowed','a Contributor cannot turn it');
reset role;
select is((select jsonb_agg(jsonb_build_array(actor_id,action,details) order by id) from public.company_log where agent_id='e1000000-0000-0000-0000-000000001029'),
 jsonb_build_array(
  jsonb_build_array('20000000-0000-0000-0000-000000000002','routine_team_chat_on',jsonb_build_object('agent_name','Ads','routine','Ads summary','change','7a000000-0000-0000-0000-000000001029')),
  jsonb_build_array('20000000-0000-0000-0000-000000000002','routine_team_chat_off',jsonb_build_object('agent_name','Ads','routine','Ads summary','change','7a000000-0000-0000-0000-000000001030'))),
 'each turn is one row naming who, the Agent and the Routine');
select is((select count(*)::int from information_schema.columns where table_schema='public' and column_name in ('deliver','deliver_to','to_team_chat','send_to_team_chat','team_chat_on')),0,'no table keeps the delivery setting');
select * from finish();
rollback;
