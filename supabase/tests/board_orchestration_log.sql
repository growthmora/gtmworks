begin;
create extension if not exists pgtap with schema extensions;
select plan(23);
-- #3365: the Activity log's row of a change to the Kanban board's orchestration settings is the server's alone. A
-- signed-in Owner may not write one with any setting, value or Agent: the function is granted to the service role only,
-- and the person it names is the one the server passes, never the calling session. PQ Learning: person 1 Owner, 2 Manager,
-- 3 and 5 Contributors, 4 Viewer; Alder: 1 Owner and 5 Contributor, so 2 is a Member of PQ Learning alone.
select ok(has_function_privilege('service_role','public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)','execute'),'the server writes an orchestration change');
select ok(not has_function_privilege('authenticated','public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)','execute')
  and not has_function_privilege('anon','public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)','execute'),'no signed-in or signed-out caller does');
select ok(to_regprocedure('public.log_board_orchestration(uuid,text,uuid,text,text,uuid)') is null,'the signed-in signature is gone');

-- The Owner signs in: the call itself is denied, with the person named and with the previous release's call, which names
-- none and reaches the function through its default to be refused.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001"}',true);
select throws_ok($$select public.log_board_orchestration(c=>'10000000-0000-0000-0000-000000000001',act=>'orchestration_changed',
  agent=>null,setting=>'auto_decompose',value=>'on',change=>'33650000-0000-4000-8000-000000000001',person=>'20000000-0000-0000-0000-000000000001')$$,
  '42501','permission denied for function log_board_orchestration','an Owner writes no orchestration change from their session');
select throws_ok($$select public.log_board_orchestration(c=>'10000000-0000-0000-0000-000000000001',act=>'orchestration_changed',
  agent=>null,setting=>'auto_decompose',value=>'on',change=>'33650000-0000-4000-8000-000000000001')$$,
  '42501','permission denied for function log_board_orchestration','nor does the previous release''s call, which names no person');
select is((select count(*)::int from public.company_log where source='board_orchestration'),0,'and the log holds no orchestration row');
reset role;

-- The server writes it under the person it names, and a call that names no person is refused before anything is written.
select throws_ok($$select public.log_board_orchestration(c=>'10000000-0000-0000-0000-000000000001',act=>'orchestration_changed',
  agent=>null,setting=>'auto_decompose',value=>'on',change=>'33650000-0000-4000-8000-000000000002')$$,
  '42501','boardOrchestrationNotAllowed','the server names the person, and a call that names none is refused');
select lives_ok($$select public.log_board_orchestration(c=>'10000000-0000-0000-0000-000000000001',act=>'orchestration_changed',
  agent=>null,setting=>'auto_decompose',value=>'off',change=>'33650000-0000-4000-8000-000000000003',person=>'20000000-0000-0000-0000-000000000001')$$,
  'the server writes the change the Engine did');
select is((select concat_ws('|',actor_id::text,actor_kind,actor_name,subject,action,source) from public.company_log where source='board_orchestration'),
  '20000000-0000-0000-0000-000000000001|person|Omar|company|orchestration_changed|board_orchestration','the row names the Owner and the act');
select is((select details from public.company_log where source='board_orchestration'),
  jsonb_build_object('setting','auto_decompose','value','off','change','33650000-0000-4000-8000-000000000003'::uuid,'private','owners'),
  'the row names the setting and its new value, private to the Administrator');
select lives_ok($$select public.log_board_orchestration(c=>'10000000-0000-0000-0000-000000000001',act=>'orchestration_changed',
  agent=>null,setting=>'auto_decompose',value=>'off',change=>'33650000-0000-4000-8000-000000000003',person=>'20000000-0000-0000-0000-000000000001')$$,
  'a retry of the one change is answered');
select is((select count(*)::int from public.company_log where source='board_orchestration'),1::int,'and writes the one row again');

-- The person the server names must be an active Owner of the Company, and the line must be one the Engine's settings make.
select throws_ok($$select public.log_board_orchestration(c=>'10000000-0000-0000-0000-000000000001',act=>'orchestration_changed',
  agent=>null,setting=>'auto_decompose',value=>'on',change=>'33650000-0000-4000-8000-000000000004',person=>'20000000-0000-0000-0000-000000000002')$$,
  '42501','boardOrchestrationNotAllowed','a Manager is no writer, even named by the server');
select throws_ok($$select public.log_board_orchestration(c=>'10000000-0000-0000-0000-000000000001',act=>'orchestration_changed',
  agent=>null,setting=>'auto_decompose',value=>'on',change=>'33650000-0000-4000-8000-000000000005',person=>'20000000-0000-0000-0000-000000000004')$$,
  '42501','boardOrchestrationNotAllowed','a Viewer is no writer either');
select throws_ok($$select public.log_board_orchestration(c=>'10000000-0000-0000-0000-000000000002',act=>'orchestration_changed',
  agent=>null,setting=>'auto_decompose',value=>'on',change=>'33650000-0000-4000-8000-000000000006',person=>'20000000-0000-0000-0000-000000000002')$$,
  '42501','boardOrchestrationNotAllowed','a person of no such Company is refused');
update public.members set role='owner', removed_at=now() where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000003';
select throws_ok($$select public.log_board_orchestration(c=>'10000000-0000-0000-0000-000000000001',act=>'orchestration_changed',
  agent=>null,setting=>'auto_decompose',value=>'on',change=>'33650000-0000-4000-8000-000000000007',person=>'20000000-0000-0000-0000-000000000003')$$,
  '42501','boardOrchestrationNotAllowed','a removed Owner is no writer');
select throws_ok($$select public.log_board_orchestration(c=>'10000000-0000-0000-0000-000000000001',act=>'board_changed',
  agent=>null,setting=>'auto_decompose',value=>'on',change=>'33650000-0000-4000-8000-000000000008',person=>'20000000-0000-0000-0000-000000000001')$$,
  '22023','boardOrchestrationLineUnknown','an act the Engine never does is refused');
select throws_ok($$select public.log_board_orchestration(c=>'10000000-0000-0000-0000-000000000001',act=>'orchestration_changed',
  agent=>null,setting=>'nonsense',value=>'on',change=>'33650000-0000-4000-8000-000000000009',person=>'20000000-0000-0000-0000-000000000001')$$,
  '22023','boardOrchestrationLineUnknown','a setting the board does not have is refused');
select throws_ok($$select public.log_board_orchestration(c=>'10000000-0000-0000-0000-000000000001',act=>'orchestration_changed',
  agent=>'3b000000-0000-0000-0000-000000000099',setting=>'auto_decompose',value=>'on',change=>'33650000-0000-4000-8000-00000000000a',
  person=>'20000000-0000-0000-0000-000000000001')$$,'22023','boardOrchestrationLineUnknown','a switch names no Agent');
select throws_ok($$select public.log_board_orchestration(c=>'10000000-0000-0000-0000-000000000001',act=>'orchestration_changed',
  agent=>'3b000000-0000-0000-0000-000000000099',setting=>'orchestrator_profile',value=>'agent',change=>'33650000-0000-4000-8000-00000000000b',
  person=>'20000000-0000-0000-0000-000000000001')$$,'22023','boardOrchestrationLineUnknown','an Agent of no such Company is refused');
select is((select count(*)::int from public.company_log where source='board_orchestration'),1::int,'none of them wrote a row');

-- A named Agent is the row's Agent, and its name with it, as the log reads it to the Administrator who sees that Agent.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile)
 values ('a3650000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','a3650000-0000-4000-8000-0000000000c1','Lead',false,'ag-outside-orchestration');
select lives_ok($$select public.log_board_orchestration(c=>'10000000-0000-0000-0000-000000000001',act=>'orchestration_changed',
  agent=>'a3650000-0000-4000-8000-000000000001',setting=>'orchestrator_profile',value=>'agent',change=>'33650000-0000-4000-8000-00000000000c',
  person=>'20000000-0000-0000-0000-000000000001')$$,'the server writes a profile change naming an Agent of the Company');
select is((select concat_ws('|',agent_id::text,details->>'setting',details->>'value',details->>'agent_name') from public.company_log
  where action='orchestration_changed' order by id desc limit 1),
 'a3650000-0000-4000-8000-000000000001|orchestrator_profile|agent|Lead','the row names the Agent and its name with the setting');
select * from finish();
rollback;
