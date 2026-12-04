begin;
create extension if not exists pgtap with schema extensions;
select plan(7);
-- #1483: every Agent learns by itself, so a change proposal may name neither of the Engine's write approvals: one is
-- refused like any other unlisted setting, a waiting one can never be approved, and every other listed setting stays.
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('e1483000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','e1483000-0000-0000-0000-000000000001','Lead','General',true,'co-10000000000000000000000000000001');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values
 ('e1483000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','e1483000-0000-0000-0000-000000000002','Lead');
insert into public.conversation_messages(company_id,conversation_id,author,person_id,author_name,body,send_key,run_id) values
 ('10000000-0000-0000-0000-000000000001','e1483000-0000-0000-0000-000000000003','person','20000000-0000-0000-0000-000000000001','Omar','Ask me first',gen_random_uuid(),'run-1');

select ok(not public.agent_change_listed('setting','memory.write_approval') and not public.agent_change_listed('setting','skills.write_approval'),
 'neither write approval is a setting a proposal may name');
select ok((select bool_and(public.agent_change_listed('setting',s)) from unnest(array['delegation.model','delegation.provider',
  'delegation.max_concurrent_children','delegation.reasoning_effort','delegation.max_spawn_depth','memory.memory_enabled',
  'memory.memory_char_limit','display.personality','timezone','agent.reasoning_effort','tts.speed']) s),'every other listed setting stays listed');

set local role service_role;
select is(public.agent_propose_change('e1483000-0000-0000-0000-000000000003','run-1','call-1',null,'setting','memory.write_approval','true','Let me ask first.')->>'state','refused',
 'an Agent proposing to ask before saving a note is refused at once');
select is(public.agent_propose_change('e1483000-0000-0000-0000-000000000003','run-1','call-2',null,'setting','skills.write_approval','true','Let me ask first.')->>'state','refused',
 'and before saving a Skill');
reset role;
select is((select count(*)::int from public.agent_change_proposals where run_id='run-1' and state='refused'),2,'both rows wait on nobody');
select throws_ok($$update public.agent_change_proposals set state='waiting' where run_id='run-1' and call_id='call-1'$$,'23514',null,
 'a write-approval proposal can never be made to wait');
select throws_ok($$insert into public.agent_change_proposals(company_id,conversation_id,run_id,call_id,agent_id,proposed_by,asked_by,change,setting,value,reason,state)
 values('10000000-0000-0000-0000-000000000001','e1483000-0000-0000-0000-000000000003','run-1','call-3','e1483000-0000-0000-0000-000000000002',
  'e1483000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','setting','skills.write_approval','true','Ask first.','waiting')$$,'23514',null,
 'nor kept waiting, so no Owner can claim or approve it');
select * from finish();
rollback;
