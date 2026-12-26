-- #3357: the Task acts' log functions are the server's alone, and each names the person the server passes rather than the
-- calling session. They run as the owner with the Role checked (a Viewer, and for a delete a Contributor, is refused), keep
-- their one-act-one-row index, and still name the Task and the Agent with no title but the Task's own. This file runs
-- against the final schema.
select json_build_object(
 'board_task_server_only',has_function_privilege('service_role','public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)','execute')
  and not has_function_privilege('authenticated','public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)','execute'),
 'task_deleted_server_only',has_function_privilege('service_role','public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)','execute')
  and not has_function_privilege('authenticated','public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)','execute')
  and not has_function_privilege('anon','public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)','execute'),
 'signed_in_signatures_gone',to_regprocedure('public.log_board_task(uuid,text,uuid,text,text,uuid)') is null
  and to_regprocedure('public.log_task_deleted(uuid,text,text,text,uuid,uuid)') is null,
 'runs_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
  where oid in ('public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)'::regprocedure,'public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)'::regprocedure)),
 'person_named',(select bool_and(position('person uuid' in pg_get_functiondef(oid))>0 and position('auth.uid()' in pg_get_functiondef(oid))=0)
  from pg_proc where oid in ('public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)'::regprocedure,'public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)'::regprocedure)),
 'viewer_refused',(select position('''contributor''' in pg_get_functiondef(oid))>0 and position('''viewer''' in pg_get_functiondef(oid))=0
  from pg_proc where oid='public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)'::regprocedure),
 'manager_only_for_a_delete',(select position('''owner''' in pg_get_functiondef(oid))>0 and position('''manager''' in pg_get_functiondef(oid))>0
  and position('''contributor''' in pg_get_functiondef(oid))=0 and position('''viewer''' in pg_get_functiondef(oid))=0
  from pg_proc where oid='public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)'::regprocedure),
 'every_act',(select position('''task_reclaimed''' in pg_get_functiondef(oid))>0 and position('''task_reassigned''' in pg_get_functiondef(oid))>0
  and position('''run_terminated''' in pg_get_functiondef(oid))>0 and position('''task_archived''' in pg_get_functiondef(oid))>0
  and position('''task_restored''' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)'::regprocedure),
 'row_forgotten',(select position('delete from public.kanban_cards' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)'::regprocedure),
 'one_act_one_row',exists(select 1 from pg_indexes where schemaname='public' and tablename='company_log' and indexname='company_log_board_task_change')
);
