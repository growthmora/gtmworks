-- #992: adopting an Agent the main Agent made writes its wait for the Company's keys, and stays closed to every browser role.
select json_build_object(
 'adoption_waits',position('agent_key_waits' in pg_get_functiondef('public.adopt_engine_agents(uuid,jsonb,uuid)'::regprocedure))>0,
 'adoption_private',(select bool_and(not has_function_privilege(r,'public.adopt_engine_agents(uuid,jsonb,uuid)','execute'))
   from unnest(array['anon','authenticated']) r)
);
