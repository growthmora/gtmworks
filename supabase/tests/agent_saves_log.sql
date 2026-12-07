begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
-- #1568 (ADR 0046): an Agent's own save, kept by gtmworks's plugin as an act on the Agent's profile, is one Activity log
-- row under the Agent's name, written once however often the act is read, naming the Skill or the memory store and never
-- a note. RS Learning's main Agent Mona and its Agent Faye; Aleem is another Company, whose Agent Sara is not RS Learning's.
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('e1000000-0000-0000-0000-000000001568','10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000001568','Mona','Leads',true,'co-10000000000000000000000000000001'),
 ('e1000000-0000-0000-0000-000000001569','10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000001569','Faye','Writing',false,'ag-e1000000000000000000000000001569'),
 ('e1000000-0000-0000-0000-000000001570','10000000-0000-0000-0000-000000000003','e0000000-0000-0000-0000-000000001570','Sara','Writing',true,'co-10000000000000000000000000000003');
create function pg_temp.saves() returns bigint language sql security definer as $$
 select count(*) from public.company_log where action like 'agent_skill_%' or action='agent_memory_saved';
$$;
-- The rows the function wrote, read by the test's owner: the worker's role writes them and reads none.
create function pg_temp.saved() returns setof public.company_log language sql security definer as $$
 select * from public.company_log where action like 'agent_skill_%' or action='agent_memory_saved';
$$;
grant execute on function pg_temp.saves() to service_role;
grant execute on function pg_temp.saved() to service_role;

set local role service_role;
select is(public.record_agent_save('10000000-0000-0000-0000-000000000001',repeat('1',32),'co-10000000000000000000000000000001','skill_learned','faq-tuesday',4000000000),
 true,'the main Agent learning a Skill is written');
select is((select jsonb_build_array(actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,created_at=to_timestamp(4000000000)) from pg_temp.saved() where details->>'act'=repeat('1',32)),
 jsonb_build_array('e1000000-0000-0000-0000-000000001568','agent','Mona','agent','e1000000-0000-0000-0000-000000001568','agent_skill_learned',
  jsonb_build_object('agent_name','Mona','skill','faq-tuesday','act',repeat('1',32)),'hermes_agent_audit',false),
 'under the Agent''s own name, naming the Skill');
select ok((select created_at<=now() from pg_temp.saved() where details->>'act'=repeat('1',32)),'a time ahead of now is never taken: the row is now');
select is(public.record_agent_save('10000000-0000-0000-0000-000000000001',repeat('1',32),'co-10000000000000000000000000000001','skill_learned','faq-tuesday',4000000000),
 false,'the same act read again writes nothing');
select is(public.record_agent_save('10000000-0000-0000-0000-000000000001',repeat('2',32),'ag-e1000000000000000000000000001569','skill_improved','social-post-copy',1700000000),
 true,'another Agent improving its Skill is written');
select is((select jsonb_build_array(actor_id,action,created_at) from pg_temp.saved() where details->>'act'=repeat('2',32)),
 jsonb_build_array('e1000000-0000-0000-0000-000000001569','agent_skill_improved',to_timestamp(1700000000)),'under that Agent, at the time it saved');
select public.record_agent_save('10000000-0000-0000-0000-000000000001',repeat('3',32),'ag-e1000000000000000000000000001569','skill_removed','old-hashtags',null);
select public.record_agent_save('10000000-0000-0000-0000-000000000001',repeat('4',32),'ag-e1000000000000000000000000001569','memory_saved','user',null);
select is((select jsonb_agg(jsonb_build_array(action,details-'act'-'agent_name') order by details->>'act') from pg_temp.saved() where details->>'act' in (repeat('3',32),repeat('4',32))),
 jsonb_build_array(jsonb_build_array('agent_skill_removed',jsonb_build_object('skill','old-hashtags')),jsonb_build_array('agent_memory_saved',jsonb_build_object('store','user'))),
 'a Skill removed names it, and a memory save names only its store');
select throws_ok($$select public.record_agent_save('10000000-0000-0000-0000-000000000001',repeat('5',32),'ag-e1000000000000000000000000001569','memory_saved','The client prefers Tuesdays',null)$$,
 '22023','saveInvalid','a note''s text is never taken for a store');
select throws_ok($$select public.record_agent_save('10000000-0000-0000-0000-000000000001',repeat('6',32),'ag-e1000000000000000000000000001569','skill_forgot','x',null)$$,
 '22023','saveInvalid','nor a kind of save this version does not know');
select throws_ok($$select public.record_agent_save('10000000-0000-0000-0000-000000000001',repeat('7',32),'co-10000000000000000000000000000003','skill_learned','x',null)$$,
 'P0002','saveAgentUnknown','another Company''s Agent is never written into this Company''s log');
reset role;
select is(pg_temp.saves(),4::bigint,'refused saves write no row');
select ok(not has_function_privilege('authenticated','public.record_agent_save(uuid,text,text,text,text,double precision)','execute'),
 'no Member writes an Agent''s save');
select * from finish();
rollback;
