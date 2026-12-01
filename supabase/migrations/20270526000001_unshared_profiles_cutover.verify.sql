-- #1074, the cutover: the work function lists the profiles the cutover took, and reads no switched-off flag itself.
select json_build_object(
 'lists',position('unsharedProfilesNotListed' in pg_get_functiondef('public.unshared_profile_work()'::regprocedure))=0,
 'reads_no_flag',pg_get_functiondef('public.unshared_profile_work()'::regprocedure) !~ '\m(skills_shared|tools_confirmed|tools_pending|agent_profiles)\M',
 'worker_only',has_function_privilege('service_role','public.unshared_profile_work()','execute')
  and not has_function_privilege('authenticated','public.unshared_profile_work()','execute')
);
