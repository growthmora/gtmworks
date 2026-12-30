begin;
create extension if not exists pgtap with schema extensions;
select plan(10);
-- #3902, ADR 0072: the sessions an Agent may recall in a chat are the ones that chat's person may read.
-- Seed (supabase/seed.sql): in RS Learning (...0001) Omar ...01 is the Administrator, ...02 a Manager, ...03 a Contributor.
insert into public.hermes_agents(id,company_id,name,profile,is_default) select v.id::uuid,'10000000-0000-0000-0000-000000000001',v.name,v.profile,false
 from (values('a3902000-0000-0000-0000-0000000000a1','Recall One','ag-a39020000000000000000000000000a1'),('a3902000-0000-0000-0000-0000000000a2','Recall Two','ag-a39020000000000000000000000000a2')) v(id,name,profile);
insert into public.member_agent_access(company_id,person_id,agent_id) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','a3902000-0000-0000-0000-0000000000a1'),
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a3902000-0000-0000-0000-0000000000a1');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) select gen_random_uuid(),'10000000-0000-0000-0000-000000000001',v.person::uuid,v.agent::uuid,'Recall',v.session
 from (values('20000000-0000-0000-0000-000000000001','a3902000-0000-0000-0000-0000000000a1','r-omar'),
  ('20000000-0000-0000-0000-000000000002','a3902000-0000-0000-0000-0000000000a1','r-manager'),
  ('20000000-0000-0000-0000-000000000003','a3902000-0000-0000-0000-0000000000a1','r-member'),('20000000-0000-0000-0000-000000000003','a3902000-0000-0000-0000-0000000000a1','r-member-2'),
  ('20000000-0000-0000-0000-000000000003','a3902000-0000-0000-0000-0000000000a2','r-member-hidden')) v(person,agent,session);
create function pg_temp.may(sessions text[],target text default 'ag-a39020000000000000000000000000a1') returns text language sql as $$
 select (select string_agg(one,',' order by one) from jsonb_array_elements_text(public.agent_recall('10000000-0000-0000-0000-000000000001','ag-a39020000000000000000000000000a1',sessions,target)->'own') one where one like 'r-%') $$;
create function pg_temp.not_may(sessions text[]) returns text language sql as $$
 select (select string_agg(one,',' order by one) from jsonb_array_elements_text(public.agent_recall('10000000-0000-0000-0000-000000000001','ag-a39020000000000000000000000000a1',sessions,'ag-a39020000000000000000000000000a1')->'others') one where one like 'r-%') $$;

select ok(not has_function_privilege('authenticated','public.agent_recall(uuid,text,text[],text)','execute') and not has_function_privilege('anon','public.agent_recall(uuid,text,text[],text)','execute'),'no person asks');
select is(pg_temp.may(array['r-member']),'r-member,r-member-2','a Member''s Conversation recalls their own, on Agents they see');
select is(pg_temp.not_may(array['r-member']),'r-manager,r-member-hidden,r-omar','and names every other as another''s');
select is(pg_temp.may(array['r-manager']),'r-manager','a Manager is no Administrator');
select is(pg_temp.may(array['r-omar']),'r-manager,r-member,r-member-2,r-member-hidden,r-omar','an Administrator''s recalls the whole Company''s');
select is(pg_temp.may(array['r-member','r-omar']),'r-member,r-member-2','the chat''s own session says whose it is, before the ones it goes on from');
select is(pg_temp.may(array['a-team-chat']),null,'a chat that is no Conversation recalls none of them');
select is(public.agent_recall('10000000-0000-0000-0000-000000000001','ag-a39020000000000000000000000000a1',array['r-member'],'ag-a39020000000000000000000000000a2'),null,'another Agent the person does not see is not read');
select is(public.agent_recall('10000000-0000-0000-0000-000000000003','ag-a39020000000000000000000000000a1',array['r-omar'],'ag-a39020000000000000000000000000a1')->'own' @> '["r-omar"]',false,'nor is another Company''s');
update public.members set removed_at=now() where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000003';
select is(pg_temp.may(array['r-member']),null,'a person who left recalls nothing');
select * from finish();
rollback;
