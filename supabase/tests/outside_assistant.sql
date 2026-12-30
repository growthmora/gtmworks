begin;
create extension if not exists pgtap with schema extensions;
select plan(62);
-- #2135 (ADR 0051): a message an Outside assistant sent in a private Conversation is one row of the Company's Activity
-- log with the person, the Agent, the action and the assistant's name in `via`, never the message's words. The assistant is
-- the registered OAuth client the request's token was issued to, with the person's live consent, never a caller's text. A
-- Viewer, a Conversation of another person's and an Agent not picked for the sender are refused; only signed-in people
-- reach it. The acts on a running Turn (#2136) are the same rule with their act named: a steer, a stop, an answer to a
-- question and a choice on a Permission request each write one row, the choice alone beside the names, and an act outside
-- those five or a choice on another act writes nothing.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('a1384000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','a1384000-0000-4000-8000-0000000000c1','Lead',true,'co-10000000000000000000000000000001'),
 ('a1384000-0000-4000-8000-000000000003','10000000-0000-0000-0000-000000000001','a1384000-0000-4000-8000-0000000000c3','Hidden',false,'ag-outside-hidden');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ('c1384000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','a1384000-0000-4000-8000-000000000001','Lead',null),
 ('c1384000-0000-4000-8000-000000000002','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','a1384000-0000-4000-8000-000000000001','Lead',null),
 ('c1384000-0000-4000-8000-000000000003','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','a1384000-0000-4000-8000-000000000003','Hidden',null);
-- The registered clients, as Supabase Auth keeps them, and each Member's consent to Claude: the Visitor, the Manager and
-- the Contributor are consented too, so their refusals are the rule's and not a missing grant.
insert into auth.oauth_clients(id,registration_type,redirect_uris,grant_types,client_name,client_type,token_endpoint_auth_method) values
 ('c2135000-0000-4000-8000-000000000001','dynamic','{https://example.com/callback}','{authorization_code,refresh_token}','Claude','public','none'),
 ('c2135000-0000-4000-8000-000000000002','dynamic','{https://example.com/callback}','{authorization_code,refresh_token}','Gone','public','none'),
 ('c2135000-0000-4000-8000-000000000003','dynamic','{https://example.com/callback}','{authorization_code,refresh_token}','Claude'||chr(27)||'[','public','none'),
 ('c2135000-0000-4000-8000-000000000004','dynamic','{https://example.com/callback}','{authorization_code,refresh_token}','','public','none');
insert into auth.oauth_consents(id,user_id,client_id,scopes,granted_at)
 select gen_random_uuid(),p.id,'c2135000-0000-4000-8000-000000000001','{email}',now() from public.people p
  where p.id in ('20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000004');
insert into auth.oauth_consents(id,user_id,client_id,scopes,granted_at) values
 (gen_random_uuid(),'20000000-0000-0000-0000-000000000001','c2135000-0000-4000-8000-000000000003','{email}',now()),
 (gen_random_uuid(),'20000000-0000-0000-0000-000000000001','c2135000-0000-4000-8000-000000000004','{email}',now());
select ok(exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_log' and column_name='via'),'the Activity log has a via column');
select is((select count(*) from public.company_log where via is not null),0::bigint,'every earlier row carries no assistant');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001","client_id":"c2135000-0000-4000-8000-000000000001"}',true);
select lives_ok($$select public.log_outside_assistant_message('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001')$$,'the person''s own Conversation records the message, through their registered assistant');
select results_eq($$select actor_id,actor_kind,subject,agent_id,action,source,via from public.company_log where source='outside_assistant'$$,
 $$values ('20000000-0000-0000-0000-000000000001'::uuid,'person','agent','a1384000-0000-4000-8000-000000000001'::uuid,'conversation_message','outside_assistant','Claude')$$,
 'one row names the person, the Agent, the action and the registered assistant');
select is((select details from public.company_log where source='outside_assistant'),
 jsonb_build_object('private',true,'teller','20000000-0000-0000-0000-000000000001'::uuid,'conversation','c1384000-0000-4000-8000-000000000001'::uuid,'agent_name','Lead'),
 'its details keep the Conversation for its reader, as a Chat''s events do');
select ok((select body is null from public.company_log where source='outside_assistant'),'never the message''s words');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000004","client_id":"c2135000-0000-4000-8000-000000000001"}',true);
select throws_ok($$select public.log_outside_assistant_message('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001')$$,'42501','conversationNotAllowed','a Viewer writing is refused');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","client_id":"c2135000-0000-4000-8000-000000000001"}',true);
select lives_ok($$select public.log_outside_assistant_message('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000002')$$,'another Member records a message in their own Conversation');
select throws_ok($$select public.log_outside_assistant_message('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001')$$,'P0002','conversationNotFound','another person''s Conversation is not theirs');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","client_id":"c2135000-0000-4000-8000-000000000001"}',true);
select throws_ok($$select public.log_outside_assistant_message('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000003')$$,'P0002','conversationNotFound','an Agent not picked for the sender is refused');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001"}',true);
select throws_ok($$select public.log_outside_assistant_message('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001')$$,'42501','outsideAssistantRequired','a browser session without an OAuth client writes nothing');
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001","client_id":"c2135000-0000-4000-8000-000000000002"}',true);
select throws_ok($$select public.log_outside_assistant_message('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001')$$,'42501','outsideAssistantRequired','an assistant with no live consent writes nothing');
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001","client_id":"c2135000-0000-4000-8000-000000000003"}',true);
select lives_ok($$select public.log_outside_assistant_message('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001')$$,'a registered name with a control character is kept whole as one line');
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001","client_id":"c2135000-0000-4000-8000-000000000004"}',true);
select throws_ok($$select public.log_outside_assistant_message('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001')$$,'42501','outsideAssistantRequired','an unnamed client writes nothing');
reset role;
select is((select array_agg(via order by id) from public.company_log where source='outside_assistant'),array['Claude','Claude','Claude'],
 'each recorded assistant is the registered name, one line, never a caller''s text');
select ok(has_function_privilege('authenticated','public.log_outside_assistant_message(uuid,uuid)','execute'),'a signed-in person reaches the log');
select ok(not has_function_privilege('anon','public.log_outside_assistant_message(uuid,uuid)','execute'),'a signed-out caller does not');
select ok(not has_function_privilege('service_role','public.log_outside_assistant_message(uuid,uuid)','execute'),'nor the service role');
-- #2137: a message an Outside assistant wrote in an Agent's Team chat is one row too, under the person's name with the
-- assistant in `via` and the Agent whose chat it went to, never the words. The Team chat is shared with everyone who may
-- see the Agent, so the row is not private. A Viewer and an Agent not picked for the sender are refused, and only the
-- registered assistant with live consent writes it.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001","client_id":"c2135000-0000-4000-8000-000000000001"}',true);
select lives_ok($$select public.log_outside_assistant_team_chat_message('10000000-0000-0000-0000-000000000001','a1384000-0000-4000-8000-000000000001')$$,'a Member''s Team chat message through their registered assistant is recorded');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000004","client_id":"c2135000-0000-4000-8000-000000000001"}',true);
select throws_ok($$select public.log_outside_assistant_team_chat_message('10000000-0000-0000-0000-000000000001','a1384000-0000-4000-8000-000000000001')$$,'42501','conversationNotAllowed','a Viewer writing in a Team chat is refused');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","client_id":"c2135000-0000-4000-8000-000000000001"}',true);
select throws_ok($$select public.log_outside_assistant_team_chat_message('10000000-0000-0000-0000-000000000001','a1384000-0000-4000-8000-000000000003')$$,'P0002','teamChatNotFound','an Agent not picked for the sender is refused');
select lives_ok($$select public.log_outside_assistant_team_chat_message('10000000-0000-0000-0000-000000000001','a1384000-0000-4000-8000-000000000001')$$,'another Member records their own Team chat message');
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003"}',true);
select throws_ok($$select public.log_outside_assistant_team_chat_message('10000000-0000-0000-0000-000000000001','a1384000-0000-4000-8000-000000000001')$$,'42501','outsideAssistantRequired','a browser session without an OAuth client writes nothing');
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","client_id":"c2135000-0000-4000-8000-000000000002"}',true);
select throws_ok($$select public.log_outside_assistant_team_chat_message('10000000-0000-0000-0000-000000000001','a1384000-0000-4000-8000-000000000001')$$,'42501','outsideAssistantRequired','an assistant with no live consent writes nothing');
reset role;
select results_eq($$select actor_id,actor_kind,subject,agent_id,action,source,via from public.company_log where action='team_chat_message' order by id$$,
 $$values ('20000000-0000-0000-0000-000000000001'::uuid,'person','agent','a1384000-0000-4000-8000-000000000001'::uuid,'team_chat_message','outside_assistant','Claude'),
  ('20000000-0000-0000-0000-000000000003'::uuid,'person','agent','a1384000-0000-4000-8000-000000000001'::uuid,'team_chat_message','outside_assistant','Claude')$$,
 'each row names the person, the Agent whose chat it was, the action and the registered assistant');
select is((select details from public.company_log where action='team_chat_message' order by id limit 1),jsonb_build_object('agent_name','Lead'),
 'its details name the Agent only, and none is private: the chat is shared');
select ok((select bool_and(body is null) from public.company_log where action='team_chat_message'),'never the message''s words');
select ok(has_function_privilege('authenticated','public.log_outside_assistant_team_chat_message(uuid,uuid)','execute')
 and not has_function_privilege('anon','public.log_outside_assistant_team_chat_message(uuid,uuid)','execute')
 and not has_function_privilege('service_role','public.log_outside_assistant_team_chat_message(uuid,uuid)','execute'),'only a signed-in person reaches it');
select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.log_outside_assistant_team_chat_message(uuid,uuid)'::regprocedure),'it runs as its owner with an empty search path');
select ok(position('assistant text' in pg_get_function_arguments('public.log_outside_assistant_team_chat_message(uuid,uuid)'::regprocedure))=0,'it takes no caller''s assistant name');
-- #2136: the acts on a running Turn go through the same rule, with the act named.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001","client_id":"c2135000-0000-4000-8000-000000000001"}',true);
select lives_ok($$select public.log_outside_assistant_act('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001','conversation_steer',null)$$,'a steer is recorded');
select lives_ok($$select public.log_outside_assistant_act('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001','conversation_stop',null)$$,'a stop is recorded');
select lives_ok($$select public.log_outside_assistant_act('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001','conversation_answer',null)$$,'an answer to a question is recorded');
select lives_ok($$select public.log_outside_assistant_act('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001','conversation_permission','always')$$,'a choice on a Permission request is recorded with the choice');
select throws_ok($$select public.log_outside_assistant_act('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001','card_changed',null)$$,'22023','outsideAssistantActUnknown','an act outside the five writes nothing');
select throws_ok($$select public.log_outside_assistant_act('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001','conversation_steer','once')$$,'22023','outsideAssistantActUnknown','a choice belongs to a Permission request alone');
select throws_ok($$select public.log_outside_assistant_act('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001','conversation_permission','maybe')$$,'22023','outsideAssistantActUnknown','a choice is one of the four');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","client_id":"c2135000-0000-4000-8000-000000000001"}',true);
select throws_ok($$select public.log_outside_assistant_act('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001','conversation_steer',null)$$,'P0002','conversationNotFound','another person''s Conversation is not theirs');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000004","client_id":"c2135000-0000-4000-8000-000000000001"}',true);
select throws_ok($$select public.log_outside_assistant_act('10000000-0000-0000-0000-000000000001','c1384000-0000-4000-8000-000000000001','conversation_stop',null)$$,'42501','conversationNotAllowed','a Viewer acting is refused');
reset role;
select results_eq($$select action,via,details->>'choice',body is null,actor_id from public.company_log where source='outside_assistant' and action not in ('conversation_message','team_chat_message') order by id$$,
 $$values ('conversation_steer','Claude',null,true,'20000000-0000-0000-0000-000000000001'::uuid),('conversation_stop','Claude',null,true,'20000000-0000-0000-0000-000000000001'::uuid),
  ('conversation_answer','Claude',null,true,'20000000-0000-0000-0000-000000000001'::uuid),('conversation_permission','Claude','always',true,'20000000-0000-0000-0000-000000000001'::uuid)$$,
 'each act is one row naming the person and the registered assistant, a Permission choice beside them and no words');
select ok(has_function_privilege('authenticated','public.log_outside_assistant_act(uuid,uuid,text,text)','execute'),'a signed-in person reaches the act log');
select ok(not has_function_privilege('anon','public.log_outside_assistant_act(uuid,uuid,text,text)','execute'),'a signed-out caller does not');
select ok(not has_function_privilege('service_role','public.log_outside_assistant_act(uuid,uuid,text,text)','execute'),'nor the service role');
-- #2138: an act on a Card of the Kanban board is one row under the person's name with the registered assistant in `via`,
-- the Card's id and its Agent's name, never a title or a comment. Making, moving, changing, commenting, stopping and
-- continuing are for a Contributor and above, passing and sending back for a Manager and above, as the browser's routes hold
-- them; an Agent hidden from the sender, an act of no name and a browser session write nothing.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","client_id":"c2135000-0000-4000-8000-000000000001"}',true);
select lives_ok($$select public.log_outside_assistant_card('10000000-0000-0000-0000-000000000001','t_card_1','moved','a1384000-0000-4000-8000-000000000001')$$,'a Contributor records a Card they moved through their registered assistant');
select results_eq($$select actor_id,actor_kind,subject,agent_id,action,source,via,body,details from public.company_log where action='kanban_card_moved'$$,
 $$values ('20000000-0000-0000-0000-000000000003'::uuid,'person','company','a1384000-0000-4000-8000-000000000001'::uuid,'kanban_card_moved','outside_assistant','Claude',null::text,
  jsonb_build_object('card','t_card_1','agent_name','Lead'))$$,
 'the row names the person, the Card, its Agent and the assistant, and keeps no words');
-- #3678 (ADR 0050 item 6): any Member who may write decides a Review, so a Contributor's pass is recorded too.
select lives_ok($$select public.log_outside_assistant_card('10000000-0000-0000-0000-000000000001','t_card_1','passed','a1384000-0000-4000-8000-000000000001')$$,'a Contributor passes a Card in review');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000002","client_id":"c2135000-0000-4000-8000-000000000001"}',true);
select lives_ok($$select public.log_outside_assistant_card('10000000-0000-0000-0000-000000000001','t_card_1','passed','a1384000-0000-4000-8000-000000000001')$$,'a Manager passes a Card in review');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000004","client_id":"c2135000-0000-4000-8000-000000000001"}',true);
select throws_ok($$select public.log_outside_assistant_card('10000000-0000-0000-0000-000000000001','t_card_1','commented',null)$$,'42501','cardNotAllowed','a Viewer writing is refused');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003","client_id":"c2135000-0000-4000-8000-000000000001"}',true);
select throws_ok($$select public.log_outside_assistant_card('10000000-0000-0000-0000-000000000001','t_card_1','moved','a1384000-0000-4000-8000-000000000003')$$,'P0002','cardAgentNotFound','an Agent not picked for the sender is refused');
select throws_ok($$select public.log_outside_assistant_card('10000000-0000-0000-0000-000000000001','t_card_1','deleted',null)$$,'22023','cardLineUnknown','an act of no name is refused');
select throws_ok($$select public.log_outside_assistant_card('10000000-0000-0000-0000-000000000001','not a task id','moved',null)$$,'22023','cardLineUnknown','a Card id that is not the Engine''s shape is refused');
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000003"}',true);
select throws_ok($$select public.log_outside_assistant_card('10000000-0000-0000-0000-000000000001','t_card_1','moved',null)$$,'42501','outsideAssistantRequired','a browser session without an OAuth client writes nothing');
reset role;
-- #2138: a Task an assistant made has the row log_kanban_card_made writes (#2157), with the assistant's name in the same
-- insert; the name is held to the column's rule and no signed-in session can write the row.
insert into public.kanban_cards(company_id,board,task_id,made_by) values ('10000000-0000-0000-0000-000000000001','launch','t_card_9','20000000-0000-0000-0000-000000000003');
select lives_ok($$select public.log_kanban_card_made('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','t_card_9','A Task','triage',null,'launch','Claude')$$,'the server writes a made Task''s row naming the assistant');
select is((select via from public.company_log where details->>'task_id'='t_card_9'),'Claude','the row carries it');
-- #5283: the row keeps the board the Task is on; a board the Task is not on, or a slug the Engine would not read, is refused.
select is((select details->>'board' from public.company_log where details->>'task_id'='t_card_9'),'launch','and the Task''s board');
select throws_ok($$select public.log_kanban_card_made('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','t_card_9','A Task','triage',null,'default')$$,'42501','cardNotAllowed','a board the Task is not on is refused');
select throws_ok($$select public.log_kanban_card_made('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','t_card_9','A Task','triage',null,'../etc')$$,'22023','cardInvalid','a board slug the Engine would not read is refused');
select throws_ok($$select public.log_kanban_card_made('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','t_card_9','A Task','triage',null,null)$$,'22023','cardInvalid','and so is no board');
select throws_ok($$select public.log_kanban_card_made('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','t_card_9','A Task','triage',null,'launch','bad'||chr(10)||'name')$$,'22023','cardInvalid','a name that breaks the column''s rule is refused');
set local role authenticated;
select throws_ok($$select public.log_kanban_card_made('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','t_card_9','A Task','triage',null,'launch','Mine')$$,'42501','permission denied for function log_kanban_card_made','no signed-in session writes a made Task''s row');
reset role;
select ok(has_function_privilege('authenticated','public.log_outside_assistant_card(uuid,text,text,uuid)','execute') and not has_function_privilege('anon','public.log_outside_assistant_card(uuid,text,text,uuid)','execute'),'only a signed-in person reaches the Card log');
select ok(not has_function_privilege('authenticated','public.outside_assistant_name()','execute'),'the assistant''s name is read only inside the database''s own functions');
select * from finish();
rollback;
