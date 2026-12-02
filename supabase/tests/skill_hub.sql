begin;
create extension if not exists pgtap with schema extensions;
select plan(9);
-- #1259: an Administrator installs a Skill from the Engine's skills hub for one Agent or for the Company, updates it and
-- removes it. Each change the Engine confirmed is one row of the Company's log under their name, naming the Skill and the
-- Agent it was for, or every Agent. A Manager and a Viewer are refused, an Agent of another Company is refused, and a
-- refusal writes no row.
create function pg_temp.hub_rows() returns jsonb language sql security definer as $$
 select coalesce(jsonb_agg(jsonb_build_array(action,details,actor_id) order by id),'[]'::jsonb) from public.company_log
  where company_id='10000000-0000-0000-0000-000000000001' and subject='company' and action like 'skill_hub_%';
$$;
-- Two Agents of the test's own, one in this Company and one in another, so the test needs no Agent from the seed.
insert into public.hermes_agents(id,company_id,name,speciality,profile) values
 ('3b000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Hub writer','Writes','ag-3b000000000000000000000000000001'),
 ('3b000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','Other writer','Writes','ag-3b000000000000000000000000000002');
create function pg_temp.agent_of(c uuid) returns uuid language sql security definer as $$
 select id from public.hermes_agents where company_id=c and id::text like '3b000000-%';
$$;
grant execute on function pg_temp.hub_rows() to authenticated;
grant execute on function pg_temp.agent_of(uuid) to authenticated;
set local role authenticated;

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.log_skill_hub('10000000-0000-0000-0000-000000000001',pg_temp.agent_of('10000000-0000-0000-0000-000000000001'),'installed','one-three-one-rule')$$,
 'an Administrator logs a hub Skill installed for one Agent');
select lives_ok($$select public.log_skill_hub('10000000-0000-0000-0000-000000000001',null,'updated','one-three-one-rule')$$,'and one updated for every Agent');
select is(pg_temp.hub_rows(),jsonb_build_array(
 jsonb_build_array('skill_hub_installed',jsonb_build_object('skill','one-three-one-rule','for','agent','agent_name',
  (select name from public.hermes_agents where id=pg_temp.agent_of('10000000-0000-0000-0000-000000000001'))),'20000000-0000-0000-0000-000000000001'),
 jsonb_build_array('skill_hub_updated',jsonb_build_object('skill','one-three-one-rule','for','company'),'20000000-0000-0000-0000-000000000001')),
 'each row names the Skill, who it was for and who changed it');
select throws_ok($$select public.log_skill_hub('10000000-0000-0000-0000-000000000001',null,'deleted','one-three-one-rule')$$,'22023','skillHubInvalid','an act it does not know');
select throws_ok($$select public.log_skill_hub('10000000-0000-0000-0000-000000000001',null,'removed','Not A Name')$$,'22023','skillHubInvalid','a name the hub would not give');
select throws_ok($$select public.log_skill_hub('10000000-0000-0000-0000-000000000001',pg_temp.agent_of('10000000-0000-0000-0000-000000000002'),'removed','one-three-one-rule')$$,
 '22023','skillHubInvalid','an Agent of another Company');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.log_skill_hub('10000000-0000-0000-0000-000000000001',null,'removed','one-three-one-rule')$$,'42501','skillHubNotAllowed','a Manager logs none');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.log_skill_hub('10000000-0000-0000-0000-000000000001',null,'removed','one-three-one-rule')$$,'42501','skillHubNotAllowed','nor does a Viewer');
select is(jsonb_array_length(pg_temp.hub_rows()),2,'a refusal writes no row');

select * from finish();
rollback;
