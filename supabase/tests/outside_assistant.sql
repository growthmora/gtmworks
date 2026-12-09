begin;
create extension if not exists pgtap with schema extensions;
select plan(15);
-- #2135 (ADR 0051): a message an Outside assistant sent in a private Conversation is one row of the Company's Activity
-- log with the person, the Agent, the action and the assistant's name in `via`, never the message's words. A Viewer, a
-- Conversation of another person's and an Agent not picked for the sender are refused; only signed-in people reach it.
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('a1384000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','a1384000-0000-4000-8000-0000000000c1','Lead','General',true,'co-10000000000000000000000000000001'),
 ('a1384000-0000-4000-8000-000000000003','10000000-0000-0000-0000-000000000001','a1384000-0000-4000-8000-0000000000c3','Hidden','Kept from the Contributor.',false,'ag-outside-hidden');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ('c1384000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','a1384000-0000-4000-8000-000000000001','Lead',null),
 ('c1384000-0000-4000-8000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','a1384000-0000-4000-8000-000000000001','Lead',null),
 ('c1384000-0000-4000-8000-000000000003','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a1384000-0000-4000-8000-000000000003','Hidden',null);
select ok(exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_log' and column_name='via'),'the Activity log has a via column');
select is((select count(*) from public.company_log where via is not null),0::bigint,'every earlier row carries no assistant');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.log_outside_assistant_message('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001','Claude')$$,'the person''s own Conversation records the message');
select results_eq($$select actor_id,actor_kind,subject,agent_id,action,source,via from public.company_log where source='outside_assistant'$$,
 $$values ('20000000-0000-0000-0000-000000000001'::uuid,'person','agent','a1384000-0000-4000-8000-000000000001'::uuid,'conversation_message','outside_assistant','Claude')$$,
 'one row names the person, the Agent, the action and the assistant');
select is((select details from public.company_log where source='outside_assistant'),
 jsonb_build_object('private',true,'teller','20000000-0000-0000-0000-000000000001'::uuid,'conversation','c1384000-0000-4000-8000-000000000001'::uuid,'agent_name','Lead'),
 'its details keep the Conversation for its reader, as a Chat''s events do');
select ok((select body is null from public.company_log where source='outside_assistant'),'never the message''s words');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.log_outside_assistant_message('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001','Claude')$$,'42501','conversationNotAllowed','a Viewer writing is refused');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select lives_ok($$select public.log_outside_assistant_message('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000002','Claude')$$,'another Member records a message in their own Conversation');
select throws_ok($$select public.log_outside_assistant_message('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001','Claude')$$,'P0002','conversationNotFound','another person''s Conversation is not theirs');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select throws_ok($$select public.log_outside_assistant_message('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000003','Claude')$$,'P0002','conversationNotFound','an Agent not picked for the sender is refused');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.log_outside_assistant_message('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001','')$$,'22023','outsideAssistantInvalid','an empty assistant name writes nothing');
select throws_ok($$select public.log_outside_assistant_message('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001',repeat('a',101))$$,'22023','outsideAssistantInvalid','nor one too long to be a name');
reset role;
select ok(has_function_privilege('authenticated','public.log_outside_assistant_message(uuid,uuid,text)','execute'),'a signed-in person reaches the log');
select ok(not has_function_privilege('anon','public.log_outside_assistant_message(uuid,uuid,text)','execute'),'a signed-out caller does not');
select ok(not has_function_privilege('service_role','public.log_outside_assistant_message(uuid,uuid,text)','execute'),'nor the service role');
select * from finish();
rollback;
