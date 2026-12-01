-- #1099, the cutover: no trigger keeps a removed Agent's profile, no function reads the record of kept profiles, and the
-- table stays with its rows, and the previous release's removal, which skipped the Engine, is closed. Nothing is dropped.
select json_build_object(
 'trigger_gone',not exists(select 1 from pg_trigger where tgrelid='public.hermes_agents'::regclass and tgname='agent_profile_leftover'),
 'no_reader',not exists(select 1 from unnest(array['public.company_key_profiles(uuid)','public.adopt_engine_agents(uuid,jsonb,uuid)',
   'public.remove_agent_for_good(uuid,uuid)','public.agent_to_remove(uuid,uuid)']) f(sig)
  where pg_get_functiondef(f.sig::regprocedure) ~ '\magent_profile_leftovers\M'),
 'keys_grant',has_function_privilege('authenticated','public.company_key_profiles(uuid)','execute'),
 'old_removal_closed',not has_function_privilege('authenticated','public.manage_hermes_agent(uuid,uuid)','execute'),
 'table_kept',to_regclass('public.agent_profile_leftovers') is not null
);
