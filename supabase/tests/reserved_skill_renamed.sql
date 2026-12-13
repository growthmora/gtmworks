begin;
create extension if not exists pgtap with schema extensions;
select plan(9);
-- #2983 (vault decision 0192, option a): a Skill renamed off a name gtmworks reserves for a shared Skill is one Activity log line
-- for the Company's Administrators, under gtmworks, naming whose Skill it was and its two names, written once. RS
-- Learning's Agent Faye; Aleem is another Company.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('e1000000-0000-0000-0000-000000002983','10000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000002983','Faye',false,'ag-e1000000000000000000000000002983');
create function pg_temp.renamed() returns setof public.company_log language sql security definer as $$
 select * from public.company_log where action='reserved_skill_renamed' order by id;
$$;
grant execute on function pg_temp.renamed() to service_role;

set local role service_role;
select is(public.record_reserved_skill_renamed('10000000-0000-0000-0000-000000000001','ag-e1000000000000000000000000002983','task-drafts','task-drafts-own'),
 true,'an Agent''s Skill renamed is written');
select is((select jsonb_build_array(actor_id,actor_kind,actor_name,subject,agent_id,details,source) from pg_temp.renamed() where details->>'profile' like 'ag-%'),
 jsonb_build_array(null,'system','gtmworks','agent','e1000000-0000-0000-0000-000000002983',
  jsonb_build_object('skill','task-drafts','renamed_to','task-drafts-own','profile','ag-e1000000000000000000000000002983','agent_name','Faye','private','owners'),'hermes_agent_audit'),
 'under gtmworks, for the Administrators, naming the Agent and both names');
select is(public.record_reserved_skill_renamed('10000000-0000-0000-0000-000000000001','ag-e1000000000000000000000000002983','task-drafts','task-drafts-own'),
 false,'the same rename written again adds nothing');
select is(public.record_reserved_skill_renamed('10000000-0000-0000-0000-000000000001','cs-10000000000000000000000000000001','task-drafts','task-drafts-own-2'),
 true,'a Skill renamed in the Company''s shared space is written');
select is((select jsonb_build_array(subject,agent_id,details->>'agent_name') from pg_temp.renamed() where details->>'profile' like 'cs-%'),
 jsonb_build_array('company',null,null),'under the Company, naming no Agent');
select throws_ok($$select public.record_reserved_skill_renamed('10000000-0000-0000-0000-000000000001','ag-e1000000000000000000000000002983','report','report-own')$$,
 '22023','reservedRenameInvalid','only a reserved name');
select throws_ok($$select public.record_reserved_skill_renamed('10000000-0000-0000-0000-000000000001','ag-e1000000000000000000000000002983','task-drafts','something-else')$$,
 '22023','reservedRenameInvalid','renamed only to <name>-own');
select throws_ok($$select public.record_reserved_skill_renamed('10000000-0000-0000-0000-000000000003','ag-e1000000000000000000000000002983','task-drafts','task-drafts-own')$$,
 'P0002','reservedRenameAgentUnknown','another Company''s Agent is never written into this Company''s log');
reset role;
select ok(not has_function_privilege('authenticated','public.record_reserved_skill_renamed(uuid,text,text,text)','execute'),
 'no Member writes the line');
select * from finish();
rollback;
