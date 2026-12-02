-- #992, the cutover: adopting an Agent the main Agent made writes its wait for the Company's keys, a message to an Agent
-- is refused by its own row's profile, not by agent_profiles, and both stay closed to every browser role.
select json_build_object(
 'adoption_waits',position('agent_key_waits' in pg_get_functiondef('public.adopt_engine_agents(uuid,jsonb,uuid)'::regprocedure))>0,
 'adoption_private',(select bool_and(not has_function_privilege(r,'public.adopt_engine_agents(uuid,jsonb,uuid)','execute'))
   from unnest(array['anon','authenticated']) r),
 'refusal_reads_row',position('agent_own_profile' in pg_get_functiondef('public.agent_profile_refusal(text,uuid,uuid)'::regprocedure))>0
  and position('agent_profiles' in pg_get_functiondef('public.agent_profile_refusal(text,uuid,uuid)'::regprocedure))=0,
 'refusal_private',(select bool_and(not has_function_privilege(r,'public.agent_profile_refusal(text,uuid,uuid)','execute'))
   from unnest(array['anon','authenticated','service_role']) r)
);
