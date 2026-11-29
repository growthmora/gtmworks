-- #1023: a replaced key and a turn-off name their keys: the action and its rule, both four-argument writers signed-in only
-- and run as the owner with the Owner and the names checked, the three-argument disconnect kept, and the log carries them.
select json_build_object(
 'replaced_kept',position('app_keys_replaced' in (select pg_get_constraintdef(oid) from pg_constraint where conrelid='public.company_audit'::regclass and conname='company_audit_action_check'))>0,
 'names_ruled',position('app_keys_replaced' in (select pg_get_constraintdef(oid) from pg_constraint where conrelid='public.company_audit'::regclass and conname='company_audit_env_names'))>0,
 'signed_in_only',(select bool_and(has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute') and not has_function_privilege('service_role',f,'execute'))
  from unnest(array['public.record_app_keys_replaced(uuid,text,uuid,text[])','public.record_app_disconnected(uuid,text,uuid,text[])']) f),
 'run_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""'] and position('is_company_owner' in pg_get_functiondef(oid))>0 and position('appsAgentNotOwn' in pg_get_functiondef(oid))>0 and position('app_env_names_ok' in pg_get_functiondef(oid))>0)
  from pg_proc where oid in ('public.record_app_keys_replaced(uuid,text,uuid,text[])'::regprocedure,'public.record_app_disconnected(uuid,text,uuid,text[])'::regprocedure)),
 'unkeyed_kept',to_regprocedure('public.record_app_disconnected(uuid,text,uuid)') is not null,
 'logged',position('app_keys_replaced' in pg_get_functiondef('public.log_company_change()'::regprocedure))>0
);
