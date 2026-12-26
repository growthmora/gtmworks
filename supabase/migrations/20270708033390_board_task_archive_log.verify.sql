-- #3339 (the function took the person's id in #3357, whose server names the writer): an archive or a restore is the Task
-- log's own function (log_board_task), the server's alone, run as the owner with an empty search path, under the person the
-- server names, and one row for a retried change. This file runs against the final schema.
select json_build_object(
 'function_exists',to_regprocedure('public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)') is not null,
 'server_only',has_function_privilege('service_role','public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)','execute')
  and not has_function_privilege('authenticated','public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)','execute'),
 'runs_as_owner',(select prosecdef and proconfig @> array['search_path=""']
  from pg_proc where oid='public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)'::regprocedure),
 'has_both_acts',(select position('''task_archived''' in pg_get_functiondef(oid))>0
  and position('''task_restored''' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)'::regprocedure),
 'under_the_person',(select position('person uuid' in pg_get_functiondef(oid))>0
  and position('''company''' in pg_get_functiondef(oid))>0 and position('''board_task''' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)'::regprocedure),
 'one_act_one_row',exists(select 1 from pg_indexes where schemaname='public' and tablename='company_log' and indexname='company_log_board_task_change')
);
