-- #2528 (#2161; the function took the person's id in #3357, whose server names the writer): the Task delete's log function
-- is the server's alone and runs as the owner, the Role it checks is an Administrator's or a Manager's alone (a Contributor
-- and a Viewer are refused), a retried write of one act keeps one row, and the function forgets gtmworks's own row beside
-- the Task. This file runs against the final schema.
select json_build_object(
 'server_only',has_function_privilege('service_role','public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)','execute')
  and not has_function_privilege('authenticated','public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)','execute')
  and not has_function_privilege('anon','public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""']
  from pg_proc where oid='public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)'::regprocedure),
 'managers_only',(select position('''owner''' in pg_get_functiondef(oid))>0 and position('''manager''' in pg_get_functiondef(oid))>0
  and position('''contributor''' in pg_get_functiondef(oid))=0 and position('auth.uid()' in pg_get_functiondef(oid))=0
  from pg_proc where oid='public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)'::regprocedure),
 'change_kept',(select position('''change''' in pg_get_functiondef(oid))>0 and position('on conflict do nothing' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)'::regprocedure),
 'row_forgotten',(select position('delete from public.kanban_cards' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)'::regprocedure),
 'names_agent',(select position('agent_id' in pg_get_functiondef(oid))>0 and position('hermes_agents' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_task_deleted(uuid,text,text,text,uuid,uuid,uuid)'::regprocedure),
 'one_act_one_row',exists(select 1 from pg_indexes where schemaname='public' and tablename='company_log' and indexname='company_log_board_task_change')
);
