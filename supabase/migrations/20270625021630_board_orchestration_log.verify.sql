-- #2163 (the function took the person's id in #3365, whose server names the writer: no session writes an orchestration
-- change): the orchestration log's own source is accepted by the log, a retried write of one change keeps one row, the
-- function is the server's alone and runs as the owner with an active Owner checked, its rows are private to the
-- Administrator, and no table was added. This file runs against the final schema.
select json_build_object(
 'source_allowed',position('board_orchestration' in pg_get_constraintdef((select oid from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_source_check')))>0,
 'one_change_one_row',exists(select 1 from pg_indexes where schemaname='public' and tablename='company_log' and indexname='company_log_board_orchestration_change')
  and (select position('change' in indexdef)>0 and position('details' in indexdef)>0 and position('board_orchestration' in indexdef)>0
   from pg_indexes where schemaname='public' and tablename='company_log' and indexname='company_log_board_orchestration_change'),
 'server_only',has_function_privilege('service_role','public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)','execute')
  and not has_function_privilege('authenticated','public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)','execute')
  and not has_function_privilege('anon','public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] and position('''owner''' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)'::regprocedure),
 'owner_only_rows',(select position('private' in pg_get_functiondef(oid))>0 and position('owners' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)'::regprocedure),
 'change_kept',(select position('''change''' in pg_get_functiondef(oid))>0 and position('on conflict do nothing' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)'::regprocedure),
 'agent_checked',(select position('hermes_agents' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)'::regprocedure)
);
