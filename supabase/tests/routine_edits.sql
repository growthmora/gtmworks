begin;
create extension if not exists pgtap with schema extensions;
select plan(9);
-- #1258: a Routine's text, its own model and its own Skills are changed by an active Owner or Manager only, as every
-- Routine change is, and each change is one row of the Company log naming who, the Agent, the Routine and what changed.
-- RS Learning: 1 Owner, 2 Manager, 3 Contributor. The fields are the Engine's job's: no table keeps them.
insert into public.agent_profiles(agent_id,company_id) values ('e1000000-0000-0000-0000-000000001258','10000000-0000-0000-0000-000000000001');
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values('e1000000-0000-0000-0000-000000001258','10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000001258','Ads','Meta ads',false,'ag-e1000000000000000000000000001258');

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select lives_ok($$select public.log_routine_edit('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001258','routine_text_changed','Weekly ads','name text','7a000000-0000-0000-0000-000000001258')$$,'a Manager changes its text and name, and it is logged');
select lives_ok($$select public.log_routine_edit('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001258','routine_model_changed','Weekly ads','anthropic/claude-haiku','7a000000-0000-0000-0000-000000001259')$$,'its model');
select lives_ok($$select public.log_routine_edit('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001258','routine_skills_changed','Weekly ads',null,'7a000000-0000-0000-0000-000000001260')$$,'its Skills put back on the Agent''s own');
select lives_ok($$select public.log_routine_edit('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001258','routine_skills_changed','Weekly ads',null,'7a000000-0000-0000-0000-000000001260')$$,'a write tried again is one row');
select throws_ok($$select public.log_routine_edit('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001258','routine_text_changed','Weekly ads','everything','7a000000-0000-0000-0000-000000001261')$$,'22023','routineInvalid','a text change names the parts it changed');
select throws_ok($$select public.log_routine_edit('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001258','routine_paused','Weekly ads',null,'7a000000-0000-0000-0000-000000001262')$$,'22023','routineInvalid','another Routine change is logged by its own function');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select throws_ok($$select public.check_routine_change('10000000-0000-0000-0000-000000000001','e1000000-0000-0000-0000-000000001258','routine_model_changed','Weekly ads',null)$$,'42501','routineNotAllowed','a Contributor cannot change it');
reset role;
select is((select jsonb_agg(jsonb_build_array(actor_id,action,details) order by id) from public.company_log where agent_id='e1000000-0000-0000-0000-000000001258'),
 jsonb_build_array(
  jsonb_build_array('20000000-0000-0000-0000-000000000002','routine_text_changed',jsonb_build_object('agent_name','Ads','routine','Weekly ads','new','name text','change','7a000000-0000-0000-0000-000000001258')),
  jsonb_build_array('20000000-0000-0000-0000-000000000002','routine_model_changed',jsonb_build_object('agent_name','Ads','routine','Weekly ads','new','anthropic/claude-haiku','change','7a000000-0000-0000-0000-000000001259')),
  jsonb_build_array('20000000-0000-0000-0000-000000000002','routine_skills_changed',jsonb_build_object('agent_name','Ads','routine','Weekly ads','change','7a000000-0000-0000-0000-000000001260'))),
 'each change is one row naming who, the Agent, the Routine and what changed');
select is((select count(*)::int from information_schema.columns where table_schema='public' and column_name in ('routine_model','routine_skills','routine_prompt','job_model','job_skills')),0,'no table keeps a Routine''s fields');
select * from finish();
rollback;
