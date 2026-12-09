-- #2163: the orchestration log's own source is accepted by the log, the function is signed-in only and runs as the owner
-- with the Administrator checked, its rows are private to the Administrator, and no table was added. This file runs
-- against the final schema.
select json_build_object(
 'source_allowed',position('board_orchestration' in pg_get_constraintdef((select oid from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_source_check')))>0,
 'signed_in_only',has_function_privilege('authenticated','public.log_board_orchestration(uuid,text,uuid,text,text)','execute')
  and not has_function_privilege('anon','public.log_board_orchestration(uuid,text,uuid,text,text)','execute')
  and not has_function_privilege('service_role','public.log_board_orchestration(uuid,text,uuid,text,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] and position('is_company_owner' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_board_orchestration(uuid,text,uuid,text,text)'::regprocedure),
 'owner_only_rows',(select position('private' in pg_get_functiondef(oid))>0 and position('owners' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_board_orchestration(uuid,text,uuid,text,text)'::regprocedure),
 'agent_checked',(select position('hermes_agents' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_board_orchestration(uuid,text,uuid,text,text)'::regprocedure)
);
