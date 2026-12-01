-- #992, the cutover: a message to an Agent is refused by its own row's profile, not by agent_profiles, and the check
-- stays closed to every role a request runs as.
select json_build_object(
 'refusal_reads_row',position('agent_own_profile' in pg_get_functiondef('public.agent_profile_refusal(text,uuid,uuid)'::regprocedure))>0
  and position('agent_profiles' in pg_get_functiondef('public.agent_profile_refusal(text,uuid,uuid)'::regprocedure))=0,
 'refusal_private',(select bool_and(not has_function_privilege(r,'public.agent_profile_refusal(text,uuid,uuid)','execute'))
   from unnest(array['anon','authenticated','service_role']) r)
);
