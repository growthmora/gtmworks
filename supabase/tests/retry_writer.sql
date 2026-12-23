begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
-- #4324: a message a rate limit ended is sent again at the limit's reset only while its writer may still send: the server
-- asks by the message's Engine row, and the answer follows the writer's Role, their place in the Company and the Agents
-- they see, as a send's does.
insert into public.companies(id,slug,name) values ('10000000-0000-0000-0000-000000004324','retry-writer','Retry Co');
insert into public.members(company_id,person_id,role) values
 ('10000000-0000-0000-0000-000000004324','20000000-0000-0000-0000-000000000001','owner'),
 ('10000000-0000-0000-0000-000000004324','20000000-0000-0000-0000-000000000002','owner'),
 ('10000000-0000-0000-0000-000000004324','20000000-0000-0000-0000-000000000003','contributor');
insert into public.hermes_agents(id,company_id,connection_id,name,profile,is_default) values
 ('f4324000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000004324',gen_random_uuid(),'Lead','co-10000000000000000000000000004324',true),
 ('f4324000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000004324',gen_random_uuid(),'Copy','ag-f4324000000000000000000000000002',false);
insert into public.member_agent_access(company_id,person_id,agent_id) values
 ('10000000-0000-0000-0000-000000004324','20000000-0000-0000-0000-000000000003','f4324000-0000-0000-0000-000000000002');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ('c4324000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000004324','20000000-0000-0000-0000-000000000003','f4324000-0000-0000-0000-000000000002','Copy','s-retry-4324');
insert into public.conversation_writers(company_id,conversation_id,send_key,person_id,message_row) values
 ('10000000-0000-0000-0000-000000004324','c4324000-0000-0000-0000-000000000001',gen_random_uuid(),'20000000-0000-0000-0000-000000000003',11),
 ('10000000-0000-0000-0000-000000004324','c4324000-0000-0000-0000-000000000001',gen_random_uuid(),'20000000-0000-0000-0000-000000000001',12);
create function pg_temp.may(message_row bigint) returns boolean language sql as $$ select public.conversation_writer_may_send('c4324000-0000-0000-0000-000000000001',message_row) $$;

select is(pg_temp.may(11),true,'a writer whose Role did not change may still send');
select is(pg_temp.may(99),true,'a message no writer is recorded for is its owner''s');

update public.members set role='viewer' where company_id='10000000-0000-0000-0000-000000004324' and person_id='20000000-0000-0000-0000-000000000003';
select is(pg_temp.may(11),false,'a writer who became a Viewer may not');
select is(pg_temp.may(99),false,'nor does an owner''s unrecorded message go');
select is(pg_temp.may(12),true,'an Administrator''s message in the same Conversation still may: the writer is asked about, not the owner');
update public.members set role='contributor',removed_at=now() where company_id='10000000-0000-0000-0000-000000004324' and person_id='20000000-0000-0000-0000-000000000003';
select is(pg_temp.may(11),false,'a writer removed from the Company may not');
update public.members set removed_at=null where company_id='10000000-0000-0000-0000-000000004324' and person_id='20000000-0000-0000-0000-000000000003';
delete from public.member_agent_access where company_id='10000000-0000-0000-0000-000000004324' and person_id='20000000-0000-0000-0000-000000000003';
select is(pg_temp.may(11),false,'a writer the Agent is hidden from may not');

-- The send asks the same rule, so the two cannot part.
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select throws_ok($$select public.start_engine_conversation('10000000-0000-0000-0000-000000004324','c4324000-0000-0000-0000-000000000001',null,'Again')$$,'P0002','conversationNotFound','and their own send is refused then too');
select throws_ok($$select public.conversation_writer_may_send('c4324000-0000-0000-0000-000000000001',11)$$,'42501',null,'a signed-in person cannot ask it');
reset role;
insert into public.member_agent_access(company_id,person_id,agent_id) values
 ('10000000-0000-0000-0000-000000004324','20000000-0000-0000-0000-000000000003','f4324000-0000-0000-0000-000000000002');
select is(pg_temp.may(11),true,'shown the Agent again, they may');
update public.members set role='manager' where company_id='10000000-0000-0000-0000-000000004324' and person_id='20000000-0000-0000-0000-000000000001';
select is(pg_temp.may(12),false,'an Administrator who no longer is one may not send in another person''s Conversation');
select is(public.conversation_writer_may_send('c4324000-0000-0000-0000-000000000009',11),false,'a Conversation that is gone has no one who may');
select * from finish();
rollback;
