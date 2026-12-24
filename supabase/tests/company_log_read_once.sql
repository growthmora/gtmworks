begin;
create extension if not exists pgtap with schema extensions;
select plan(6);
-- The Activity log of a year (#4809): its read policy asked six functions for every row, so 40,000 rows were stopped at the
-- database's 8 seconds. What must stay true is that no function is handed a row's own column, however the policy grows.
insert into public.hermes_agents(id,company_id,name,profile) values
 ('70000000-0000-0000-0000-000000048091','10000000-0000-0000-0000-000000000001','Seen','seen-4809'),
 ('70000000-0000-0000-0000-000000048092','10000000-0000-0000-0000-000000000001','Hidden','hidden-4809');
insert into public.member_agent_access(company_id,person_id,agent_id) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000005','70000000-0000-0000-0000-000000048091') on conflict do nothing;
delete from public.member_agent_access where person_id='20000000-0000-0000-0000-000000000005' and agent_id='70000000-0000-0000-0000-000000048092';
create function pg_temp.plan_of(query text) returns text language plpgsql as $$
declare line text; whole text:='';
begin for line in execute 'explain (verbose) '||query loop whole:=whole||line||E'\n'; end loop; return whole; end $$;
grant execute on function pg_temp.plan_of(text) to authenticated;

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000005',true);
select unalike(pg_temp.plan_of('select count(*) from public.company_log'),'%SubPlan%','no part of the read is asked again for each row');
select ok(pg_temp.plan_of('select count(*) from public.company_log') !~ '[a-z_]+\((company_log\.)?(id|company_id|agent_id|actor_id|card_agent_id|card_conversation_agent_id|details|source)\M',
 'no function is handed a row''s own column');
-- The list of hidden Agents says what can_see_agent says of each Agent, for each Role.
select ok('70000000-0000-0000-0000-000000048092'=any(public.agents_hidden_from_me()) and '70000000-0000-0000-0000-000000048091'<>all(public.agents_hidden_from_me()),
 'a Contributor is refused an Agent they were not given, and not one they were');
reset role;
create temp table asked(person uuid,agent uuid,refused boolean,listed boolean);
grant all on asked to authenticated;
select set_config('test.agents',(select json_agg(json_build_array(company_id,id))::text from public.hermes_agents),true);
do $$ declare each uuid; begin
 for each in select distinct person_id from public.members loop
  perform set_config('request.jwt.claim.sub',each::text,true); set local role authenticated;
  insert into asked select each,(pair->>1)::uuid,not public.can_see_agent((pair->>0)::uuid,(pair->>1)::uuid),(pair->>1)::uuid=any(public.agents_hidden_from_me())
   from json_array_elements(current_setting('test.agents')::json) pair where public.is_member((pair->>0)::uuid);
  reset role;
 end loop; end $$;
select ok((select count(*) from asked where refused)>0 and (select count(*) from asked where not refused)>0,'both kinds are asked about');
select is((select count(*)::int from asked where refused is distinct from listed),0,'every person is refused the Agents can_see_agent refuses them, and no other');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-0000000fffff',true);
set local role authenticated;
select is((select count(*)::int from public.company_log),0,'someone who is a Member of no Company reads nothing');
select * from finish();
rollback;
