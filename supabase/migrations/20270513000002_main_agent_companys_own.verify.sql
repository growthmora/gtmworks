-- #1096, the first step: removing an Agent is one function that refuses the main Agent, the previous release's two
-- functions kept their signatures until the cutover, and the main mark is refused on any Agent but the Company's own.
-- This file runs against the final schema, after the cutover removed the previous signatures.
select json_build_object(
 'remove_only',to_regprocedure('public.manage_hermes_agent(uuid,uuid)') is not null
  and has_function_privilege('authenticated','public.remove_agent_for_good(uuid,uuid)','execute'),
 'previous_signature_gone',to_regprocedure('public.manage_hermes_agent(uuid,text,uuid,uuid)') is null,
 'leased_remove_only',to_regprocedure('public.manage_hermes_agent_leased(uuid,uuid,uuid)') is not null
  and has_function_privilege('authenticated','public.manage_hermes_agent_leased(uuid,uuid,uuid)','execute'),
 'previous_leased_gone',to_regprocedure('public.manage_hermes_agent_leased(uuid,uuid,text,uuid,uuid)') is null,
 'main_guard',exists(select 1 from pg_trigger where tgrelid='public.hermes_agents'::regclass and tgname='main_agent_profile'
  and not tgisinternal),
 'one_default',to_regclass('public.hermes_one_default') is not null
);
