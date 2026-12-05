-- #1455: whom an Agent works with is signed-in only, runs as the owner, and answers through agent_visible_to.
select json_build_object(
 'signed_in_only',has_function_privilege('authenticated','public.agent_audience(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.agent_audience(uuid,uuid)','execute')
  and not has_function_privilege('service_role','public.agent_audience(uuid,uuid)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.agent_audience(uuid,uuid)'::regprocedure),
 'visibility',position('agent_visible_to' in pg_get_functiondef('public.agent_audience(uuid,uuid)'::regprocedure))>0
  and position('can_see_agent' in pg_get_functiondef('public.agent_audience(uuid,uuid)'::regprocedure))>0
);
