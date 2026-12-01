-- #1152: a Company holding no key keeps each wait on an Agent's own profile as a clean-up, the worker lists those, and
-- only the server may.
select json_build_object(
 'finish_keeps_own',position('agent_own_profile(c,w.agent_id) is null' in pg_get_functiondef('public.finish_provider_key_change(uuid,text,boolean,text[],boolean)'::regprocedure))>0,
 'settle_keeps_own',position('agent_own_profile(c,w.agent_id) is null' in pg_get_functiondef('public.settle_provider_key_holds(uuid,text[],bigint)'::regprocedure))>0,
 'clean_listed_for_server',has_function_privilege('service_role','public.agent_key_clean_work()','execute'),
 'clean_private',(select bool_and(not has_function_privilege(r,'public.agent_key_clean_work()','execute')) from unnest(array['anon','authenticated']) r)
);
