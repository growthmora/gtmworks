-- #1058, the cutover: the keeper record is read by nothing, and the table stays with its rows. The Agent on a Company's
-- own profile is still named, and every function that keeps its signature still answers.
select json_build_object(
 'keeper_not_read',position('company_profile_keepers' in pg_get_functiondef('public.company_profile_keeper(uuid)'::regprocedure))=0,
 'agent_still_named',position('company_profile_agent' in pg_get_functiondef('public.company_profile_keeper(uuid)'::regprocedure))>0,
 'keeper_kept',to_regclass('public.company_profile_keepers') is not null,
 'callers_kept',to_regprocedure('public.company_app_agents(uuid)') is not null
  and to_regprocedure('public.company_key_profiles(uuid)') is not null
  and to_regprocedure('public.agent_move_work()') is not null
  and to_regprocedure('public.agent_profile_work()') is not null
);
