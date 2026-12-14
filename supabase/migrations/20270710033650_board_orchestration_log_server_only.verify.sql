-- #3365: the orchestration settings' log function is the server's alone, and names the person the server passes rather
-- than the calling session. It runs as the owner with an active Owner of the Company checked, keeps its
-- one-change-one-row index and its rows private to the Administrator, and still names the setting, what it went to and the
-- Agent. This file runs against the final schema.
select json_build_object(
 'board_orchestration_server_only',has_function_privilege('service_role','public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)','execute')
  and not has_function_privilege('authenticated','public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)','execute')
  and not has_function_privilege('anon','public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)','execute'),
 'signed_in_signature_gone',to_regprocedure('public.log_board_orchestration(uuid,text,uuid,text,text,uuid)') is null,
 'runs_as_owner',(select prosecdef and proconfig @> array['search_path=""']
  from pg_proc where oid='public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)'::regprocedure),
 'person_named',(select position('person uuid' in pg_get_functiondef(oid))>0 and position('auth.uid()' in pg_get_functiondef(oid))=0
  from pg_proc where oid='public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)'::regprocedure),
 'active_owner_checked',(select position('''owner''' in pg_get_functiondef(oid))>0 and position('removed_at' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)'::regprocedure),
 'owner_only_rows',(select position('''private''' in pg_get_functiondef(oid))>0 and position('''owners''' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)'::regprocedure),
 'change_kept',(select position('''change''' in pg_get_functiondef(oid))>0 and position('on conflict do nothing' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)'::regprocedure),
 'agent_checked',(select position('hermes_agents' in pg_get_functiondef(oid))>0
  from pg_proc where oid='public.log_board_orchestration(uuid,text,uuid,text,text,uuid,uuid)'::regprocedure),
 'one_change_one_row',exists(select 1 from pg_indexes where schemaname='public' and tablename='company_log' and indexname='company_log_board_orchestration_change')
);
