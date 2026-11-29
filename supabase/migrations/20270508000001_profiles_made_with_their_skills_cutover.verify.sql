-- #1057, the cutover: the readers that decide whether a Run starts wait for no confirmation of a profile's tools or
-- shared Skills, and keep their signatures.
select json_build_object(
 'readers_wait_for_no_confirmation',position('tools_' in pg_get_functiondef('public.company_profile_ready(uuid)'::regprocedure))=0
  and position('skills_shared' in pg_get_functiondef('public.company_profile_ready(uuid)'::regprocedure))=0
  and position('tools_' in pg_get_functiondef('public.agent_profile_refusal(text,uuid,uuid)'::regprocedure))=0
  and position('skills_shared' in pg_get_functiondef('public.agent_profile_refusal(text,uuid,uuid)'::regprocedure))=0
);
