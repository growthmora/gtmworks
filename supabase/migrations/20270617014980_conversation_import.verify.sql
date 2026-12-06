-- #1498: the server's alone, run as the owner; no person calls it.
select json_build_object(
 'server_only',has_function_privilege('service_role','public.import_engine_conversation(uuid,uuid,uuid,uuid,text)','execute')
  and not has_function_privilege('authenticated','public.import_engine_conversation(uuid,uuid,uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.import_engine_conversation(uuid,uuid,uuid,uuid,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.import_engine_conversation(uuid,uuid,uuid,uuid,text)'::regprocedure)
);
