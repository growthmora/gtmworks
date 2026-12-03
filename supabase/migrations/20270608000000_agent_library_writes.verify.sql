-- #1263: the Library's log takes an upload and a new folder in the work folder beside a deletion, is signed-in only, runs
-- as the owner with the Role and the Agent checked, and writes the Company log's row. No table is added.
select json_build_object(
 'acts',position('folder_made' in pg_get_functiondef('public.log_library_change(uuid,uuid,text,text,text)'::regprocedure))>0
  and position('uploaded' in pg_get_functiondef('public.log_library_change(uuid,uuid,text,text,text)'::regprocedure))>0
  and position('''deleted''' in pg_get_functiondef('public.log_library_change(uuid,uuid,text,text,text)'::regprocedure))>0,
 'signed_in_only',has_function_privilege('authenticated','public.log_library_change(uuid,uuid,text,text,text)','execute')
  and not has_function_privilege('anon','public.log_library_change(uuid,uuid,text,text,text)','execute')
  and not has_function_privilege('service_role','public.log_library_change(uuid,uuid,text,text,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.log_library_change(uuid,uuid,text,text,text)'::regprocedure),
 'checked',position('check_library_change' in pg_get_functiondef('public.log_library_change(uuid,uuid,text,text,text)'::regprocedure))>0
);
