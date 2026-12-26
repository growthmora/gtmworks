-- #2159 (the function took the person's id in #3357, whose server names the writer: no session writes a Task act): the Task
-- log's own source is accepted by the log, a retried write of one act keeps one row, the function is the server's alone and
-- runs as the owner with the Role checked (a Viewer is refused), and no table was added. This file runs against the final
-- schema.
select json_build_object(
 'earlier_sources_kept',(select bool_and(position(quote_literal(name) in def)>0) from unnest(array['board_orchestration','outside_assistant','kanban_cards']) name,
  (select pg_get_constraintdef(oid) def from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_source_check') c),
 'source_allowed',position('board_task' in pg_get_constraintdef((select oid from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_source_check')))>0,
 'one_act_one_row',exists(select 1 from pg_indexes where schemaname='public' and tablename='company_log' and indexname='company_log_board_task_change')
  and (select position('change' in indexdef)>0 and position('details' in indexdef)>0 and position('board_task' in indexdef)>0
   from pg_indexes where schemaname='public' and tablename='company_log' and indexname='company_log_board_task_change'),
 'server_only',has_function_privilege('service_role','public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)','execute')
  and not has_function_privilege('authenticated','public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""']
  from pg_proc where oid='public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)'::regprocedure),
 'viewer_refused',(select position('''contributor''' in pg_get_functiondef(oid))>0 and position('''viewer''' in pg_get_functiondef(oid))=0
  from pg_proc where oid='public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)'::regprocedure),
 'change_kept',(select position('''change''' in pg_get_functiondef(oid))>0 and position('on conflict do nothing' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)'::regprocedure),
 'agent_checked',(select position('hermes_agents' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)'::regprocedure)
);
