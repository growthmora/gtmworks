begin;
create extension if not exists pgtap with schema extensions;
select plan(29);
-- #3357: the Activity log's rows of an act on a Kanban Task are the server's alone. A signed-in Owner may not write one with
-- any Task id, however they call the functions: they are granted to the service role only, and the person they name is the
-- one the server passes, never the calling session. PQ Learning: person 1 Owner, 2 Manager, 3 and 5 Contributors, 4 Viewer;
-- Alder: 1 Owner and 5 Contributor, so 2 is a Member of PQ Learning alone.
select ok(has_function_privilege('service_role','public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)','execute'),'the server writes a Task act');
select ok(not has_function_privilege('authenticated','public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)','execute'),'no signed-in or signed-out caller does');
select ok(to_regprocedure('public.log_board_task(uuid,text,uuid,text,text,uuid)') is null
  and to_regprocedure('public.log_board_task(uuid,text,uuid,text,text,uuid,uuid)') is null,'the signed-in signature is gone, and the one with no board');
select ok(not has_function_privilege('authenticated','public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)','execute')
  and has_function_privilege('service_role','public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)','execute'),'nor writes the delete''s row');

-- The Owner signs in: a Task the Engine does not hold is refused before anything is written, and the call itself is denied.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"20000000-0000-0000-0000-000000000001"}',true);
select throws_ok($$select public.log_board_task(c=>'10000000-0000-0000-0000-000000000001',act=>'task_archived',agent=>null,
  task=>'t_nothere',title=>'A Task',change=>'33570000-0000-4000-8000-000000000001',person=>'20000000-0000-0000-0000-000000000001',board=>'launch')$$,
  '42501','permission denied for function log_board_task','an Owner writes no Task act from their session, whatever Task they name');
select throws_ok($$select public.log_task_deleted(c=>'10000000-0000-0000-0000-000000000001',board=>'default',task=>'t_nothere',
  title=>'A Task',agent=>null,change=>'33570000-0000-4000-8000-00000000000a',person=>'20000000-0000-0000-0000-000000000001')$$,
  '42501','permission denied for function log_task_deleted','an Owner writes no delete''s row from their session either');
select is((select count(*)::int from public.company_log where source='board_task'),0,'and the log holds no row of either');
reset role;
insert into public.kanban_cards(company_id,task_id,made_by) values ('10000000-0000-0000-0000-000000000001','t_gone','20000000-0000-0000-0000-000000000001');

-- The server writes it, under the person it names, after the Engine's own act has answered: the Engine's list is not read
-- (the Task id may be gone by then), and the person's session is nowhere in the row.
select lives_ok($$select public.log_board_task(c=>'10000000-0000-0000-0000-000000000001',act=>'task_archived',agent=>null,
  task=>'t_nothere',title=>'A Task',change=>'33570000-0000-4000-8000-000000000001',person=>'20000000-0000-0000-0000-000000000001',board=>'launch')$$,
  'the server writes the act the Engine did');
select results_eq($$select actor_id,actor_kind,actor_name,subject,agent_id,action,source,details from public.company_log where source='board_task'$$,
 $$values ('20000000-0000-0000-0000-000000000001'::uuid,'person','Omar','company',null::uuid,'task_archived','board_task',
  jsonb_build_object('task','t_nothere','board','launch','title','A Task','change','33570000-0000-4000-8000-000000000001'::uuid))$$,
 'the row names the person, the Task, its board and its title, and nothing else');
select lives_ok($$select public.log_board_task(c=>'10000000-0000-0000-0000-000000000001',act=>'task_archived',agent=>null,
  task=>'t_nothere',title=>'A Task',change=>'33570000-0000-4000-8000-000000000001',person=>'20000000-0000-0000-0000-000000000001',board=>'launch')$$,
  'a retry of the one act is answered');
select is((select count(*)::int from public.company_log where source='board_task'),1::int,'and writes the one row again');

-- The person the server names must be an active Member who may write, and the line must be one of the acts the Engine does.
select throws_ok($$select public.log_board_task(c=>'10000000-0000-0000-0000-000000000001',act=>'task_archived',agent=>null,
  task=>'t_nothere',title=>'A Task',change=>'33570000-0000-4000-8000-000000000002',person=>'20000000-0000-0000-0000-000000000004',board=>'launch')$$,
  '42501','boardTaskNotAllowed','a Viewer is no writer, even named by the server');
select throws_ok($$select public.log_board_task(c=>'10000000-0000-0000-0000-000000000003',act=>'task_archived',agent=>null,
  task=>'t_nothere',title=>'A Task',change=>'33570000-0000-4000-8000-000000000003',person=>'20000000-0000-0000-0000-000000000002',board=>'launch')$$,
  '42501','boardTaskNotAllowed','a person of no such Company is refused');
select throws_ok($$select public.log_board_task(c=>'10000000-0000-0000-0000-000000000001',act=>'task_deleted',agent=>null,
  task=>'t_nothere',title=>'A Task',change=>'33570000-0000-4000-8000-000000000004',person=>'20000000-0000-0000-0000-000000000001',board=>'launch')$$,
  '22023','boardTaskLineUnknown','an act the Engine never does is refused');
select throws_ok($$select public.log_board_task(c=>'10000000-0000-0000-0000-000000000001',act=>'task_archived',agent=>null,
  task=>'../etc',title=>'A Task',change=>'33570000-0000-4000-8000-000000000005',person=>'20000000-0000-0000-0000-000000000001',board=>'launch')$$,
  '22023','boardTaskLineUnknown','a Task id that is not the Engine''s is refused');
select throws_ok($$select public.log_board_task(c=>'10000000-0000-0000-0000-000000000001',act=>'task_reclaimed',
  agent=>'3b000000-0000-0000-0000-000000000099',task=>'t_nothere',title=>'A Task',change=>'33570000-0000-4000-8000-000000000006',
  person=>'20000000-0000-0000-0000-000000000001',board=>'launch')$$,'22023','boardTaskLineUnknown','an Agent of no such Company is refused');
-- #5283: the board is a slug the Engine reads (lib/board-slug.mjs), never left out.
select throws_ok(format($$select public.log_board_task(c=>'10000000-0000-0000-0000-000000000001',act=>'task_archived',agent=>null,
  task=>'t_nothere',title=>'A Task',change=>'33570000-0000-4000-8000-00000000000b',person=>'20000000-0000-0000-0000-000000000001',board=>%L)$$,slug),
  '22023','boardTaskLineUnknown',format('a board the Engine would not read is refused: %s',coalesce(slug,'none')))
 from unnest(array['../etc','Launch','-launch',repeat('a',65),'',null]) slug;
select is((select count(*)::int from public.company_log where source='board_task'),1::int,'none of them wrote a row');

-- A named Agent is the row's Agent, and its name with it, as the log reads it to every Member who sees that Agent.
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile)
 values ('a3570000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001','a3570000-0000-4000-8000-0000000000c1','Lead',false,'ag-outside-boardtask');
select lives_ok($$select public.log_board_task(c=>'10000000-0000-0000-0000-000000000001',act=>'task_reassigned',
  agent=>'a3570000-0000-4000-8000-000000000001',task=>'t_nothere',title=>'A Task',change=>'33570000-0000-4000-8000-000000000007',
  person=>'20000000-0000-0000-0000-000000000002',board=>'launch')$$,'the server writes a reassign to an Agent of the Company');
select is((select details from public.company_log where action='task_reassigned'),
 jsonb_build_object('task','t_nothere','board','launch','title','A Task','agent_name','Lead','change','33570000-0000-4000-8000-000000000007'::uuid),
 'the row names the Agent and its name with the Task');

-- The delete's row, and gtmworks's row beside the Task forgotten in the same step, both written by the server.
select lives_ok($$select public.log_task_deleted(c=>'10000000-0000-0000-0000-000000000001',board=>'default',task=>'t_gone',
  title=>'Gone',agent=>null,change=>'33570000-0000-4000-8000-000000000008',person=>'20000000-0000-0000-0000-000000000002')$$,
  'the server writes a delete under the Manager who asked');
select is((select actor_id from public.company_log where action='task_deleted'),'20000000-0000-0000-0000-000000000002'::uuid,
  'the row names that person');
select is((select count(*)::int from public.kanban_cards where task_id='t_gone'),0::int,'and gtmworks''s row beside the Task is forgotten');
select throws_ok($$select public.log_task_deleted(c=>'10000000-0000-0000-0000-000000000001',board=>'default',task=>'t_gone',
  title=>'Gone',agent=>null,change=>'33570000-0000-4000-8000-000000000009',person=>'20000000-0000-0000-0000-000000000003')$$,
  '42501','boardTaskNotAllowed','a Contributor is no one to delete a Task, even named by the server');
select * from finish();
rollback;
