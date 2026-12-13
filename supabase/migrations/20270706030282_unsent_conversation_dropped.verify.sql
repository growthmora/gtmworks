-- #3028 (was #2925): only the server lets a refused first send's row go, as the owner with search_path empty.
select json_build_object(
 'drop_by_server',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.drop_unsent_conversation(uuid,uuid)'::regprocedure)
  and has_function_privilege('service_role','public.drop_unsent_conversation(uuid,uuid)','execute')
  and not has_function_privilege('authenticated','public.drop_unsent_conversation(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.drop_unsent_conversation(uuid,uuid)','execute')
);
