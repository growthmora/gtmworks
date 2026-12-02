-- #1260: the Library's check and its log are signed-in only, run as the owner with the Role and the Agent checked, and
-- the log writes the Company log's row. No table is added.
select json_build_object(
 'signed_in_only',has_function_privilege('authenticated','public.check_library_change(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.check_library_change(uuid,uuid)','execute')
  and not has_function_privilege('service_role','public.check_library_change(uuid,uuid)','execute')
  and has_function_privilege('authenticated','public.log_library_change(uuid,uuid,text,text,text)','execute')
  and not has_function_privilege('anon','public.log_library_change(uuid,uuid,text,text,text)','execute')
  and not has_function_privilege('service_role','public.log_library_change(uuid,uuid,text,text,text)','execute'),
 'run_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""'])
  from pg_proc where oid in ('public.check_library_change(uuid,uuid)'::regprocedure,'public.log_library_change(uuid,uuid,text,text,text)'::regprocedure)),
 'checked',position('check_library_change' in pg_get_functiondef('public.log_library_change(uuid,uuid,text,text,text)'::regprocedure))>0,
 'logged',position('company_log' in pg_get_functiondef('public.log_library_change(uuid,uuid,text,text,text)'::regprocedure))>0
);
