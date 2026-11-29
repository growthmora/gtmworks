-- #1021: a connect names a keyed server's keys: the column and its rule, the four-argument writer signed-in only and run as
-- the owner with the Owner and the names checked, the three-argument writer kept for a connect with no key, and the log carries them.
select json_build_object(
 'names_kept',exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_audit' and column_name='key_names'),
 'names_ruled',exists(select 1 from pg_constraint where conrelid='public.company_audit'::regclass and conname='company_audit_key_names'),
 'signed_in_only',has_function_privilege('authenticated','public.record_app_connected(uuid,text,uuid,text[])','execute')
  and not has_function_privilege('anon','public.record_app_connected(uuid,text,uuid,text[])','execute')
  and not has_function_privilege('service_role','public.record_app_connected(uuid,text,uuid,text[])','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.record_app_connected(uuid,text,uuid,text[])'::regprocedure)
  and position('is_company_owner' in pg_get_functiondef('public.record_app_connected(uuid,text,uuid,text[])'::regprocedure))>0
  and position('appsAgentNotOwn' in pg_get_functiondef('public.record_app_connected(uuid,text,uuid,text[])'::regprocedure))>0,
 'unkeyed_kept',to_regprocedure('public.record_app_connected(uuid,text,uuid)') is not null,
 'logged',position('key_names' in pg_get_functiondef('public.log_company_change()'::regprocedure))>0
);
