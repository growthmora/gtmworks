-- #1096, the cutover: no function takes an intent or a replacement, the one removal refuses the main Agent, and the
-- database still refuses a main mark on any Agent but the Company's own.
select json_build_object(
 'remove_only',position('intent' in pg_get_functiondef('public.manage_hermes_agent(uuid,uuid)'::regprocedure))=0
  and position('replacement' in pg_get_functiondef('public.manage_hermes_agent(uuid,uuid)'::regprocedure))=0,
 'main_refused',position('hermesMainAgent' in pg_get_functiondef('public.manage_hermes_agent(uuid,uuid)'::regprocedure))>0,
 'leased_remove_only',to_regprocedure('public.manage_hermes_agent_leased(uuid,uuid,text,uuid,uuid)') is null
  and to_regprocedure('public.manage_hermes_agent_leased(uuid,uuid,uuid)') is not null,
 'one_default',to_regclass('public.hermes_one_default') is not null,
 'main_guard',exists(select 1 from pg_trigger where tgrelid='public.hermes_agents'::regclass and tgname='main_agent_profile'
  and not tgisinternal)
);
