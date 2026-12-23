-- #4203: the line of an event that started a Run is written by the server role alone, by a security definer function with
-- an empty search path.
select json_build_object(
 'server_only',has_function_privilege('service_role','public.record_agent_event(uuid,uuid,text,boolean)','execute')
  and not has_function_privilege('authenticated','public.record_agent_event(uuid,uuid,text,boolean)','execute')
  and not has_function_privilege('anon','public.record_agent_event(uuid,uuid,text,boolean)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.record_agent_event(uuid,uuid,text,boolean)'::regprocedure)
);
