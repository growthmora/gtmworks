-- #1498: a person's own call, run as the owner, never an anonymous one.
select json_build_object(
 'signed_in',has_function_privilege('authenticated','public.import_engine_conversation(uuid,uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.import_engine_conversation(uuid,uuid,uuid,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.import_engine_conversation(uuid,uuid,uuid,text)'::regprocedure)
);
