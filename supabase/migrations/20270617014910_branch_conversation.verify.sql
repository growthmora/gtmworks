-- #1491: only the server asks it (the session it keeps is the Engine's answer), and it runs as the owner.
select json_build_object(
 'server_only',has_function_privilege('service_role','public.branch_conversation(uuid,uuid,uuid,uuid,text)','execute')
  and not has_function_privilege('authenticated','public.branch_conversation(uuid,uuid,uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.branch_conversation(uuid,uuid,uuid,uuid,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.branch_conversation(uuid,uuid,uuid,uuid,text)'::regprocedure)
);
