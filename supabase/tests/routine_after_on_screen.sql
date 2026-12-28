begin;
create extension if not exists pgtap with schema extensions;
select plan(8);
-- #5426: what a Routine starts after is an Administrator's to set or remove on the screen, and each change is one row naming who, the
-- Agent and the Routine, never a source. RS Learning: 1 Administrator, 2 Manager, 3 Contributor.
insert into public.agent_profiles(agent_id,company_id) values ('e1000000-0000-0000-0000-000000005426','10000000-0000-0000-0000-000000000001');
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values('e1000000-0000-0000-0000-000000005426','10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000005426','Ads',false,'ag-e1000000000000000000000000005426');

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000005426','routine_after_set','Daily plan',null,'7a000000-0000-0000-0000-000000005426',true,'a1b2c3d4e5f6')$$,'an Administrator sets it, and it is logged');
select lives_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000005426','routine_after_removed','Daily plan',null,'7a000000-0000-0000-0000-000000005427',true,'a1b2c3d4e5f6')$$,'and removes it');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.check_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000005426','routine_after_set','Daily plan',null)$$,'42501','routineNotAllowed','a Manager cannot set it');
select throws_ok($$select public.log_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000005426','routine_after_removed','Daily plan',null,'7a000000-0000-0000-0000-000000005428',true,'a1b2c3d4e5f6')$$,'42501','routineNotAllowed','nor remove it');
select lives_ok($$select public.check_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000005426','routine_options_changed','Daily plan',null)$$,'how it runs stays a Manager''s to change');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select throws_ok($$select public.check_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000005426','routine_after_set','Daily plan',null)$$,'42501','routineNotAllowed','a Contributor cannot set it');
select throws_ok($$select public.check_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000005426','routine_after_removed','Daily plan',null)$$,'42501','routineNotAllowed','nor remove it');
reset role;
select is((select jsonb_agg(jsonb_build_array(actor_id,action,details) order by id) from public.company_log where agent_id='e1000000-0000-0000-0000-000000005426'),
 jsonb_build_array(
  jsonb_build_array('20000000-0000-0000-0000-000000000001','routine_after_set',jsonb_build_object('agent_name','Ads','routine','Daily plan','change','7a000000-0000-0000-0000-000000005426','routine_id','a1b2c3d4e5f6')),
  jsonb_build_array('20000000-0000-0000-0000-000000000001','routine_after_removed',jsonb_build_object('agent_name','Ads','routine','Daily plan','change','7a000000-0000-0000-0000-000000005427','routine_id','a1b2c3d4e5f6'))),
 'each change is one row, and names no source');
select * from finish();
rollback;
