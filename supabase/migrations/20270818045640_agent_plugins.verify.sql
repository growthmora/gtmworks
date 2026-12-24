-- #4564: the line of a plugin's change is written for a signed-in person alone, by a security definer function with an empty
-- search path that asks whether they are an Administrator.
select json_build_object(
 'signed_in_only',has_function_privilege('authenticated','public.log_agent_plugin(uuid,uuid,text,text)','execute')
  and not has_function_privilege('anon','public.log_agent_plugin(uuid,uuid,text,text)','execute')
  and not has_function_privilege('service_role','public.log_agent_plugin(uuid,uuid,text,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.log_agent_plugin(uuid,uuid,text,text)'::regprocedure),
 'checks_owner',position('is_company_owner' in pg_get_functiondef('public.log_agent_plugin(uuid,uuid,text,text)'::regprocedure))>0
);
