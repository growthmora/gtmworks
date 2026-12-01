-- #1097, the first step: the one function that answers an Agent's own profile and the Look functions with no template
-- are there; the previous release's functions keep their signatures. This file runs against the final schema.
select json_build_object(
 'own_profile',to_regprocedure('public.agent_own_profile(uuid,uuid)') is not null,
 'role_looks',to_regprocedure('public.ready_role_looks(uuid,text[])') is not null
  and has_function_privilege('authenticated','public.ready_role_looks(uuid,text[])','execute'),
 'new_look',to_regprocedure('public.give_new_agent_look(uuid,uuid,boolean)') is not null,
 'previous_looks_kept',to_regprocedure('public.ready_made_looks(uuid,text[])') is not null
  and to_regprocedure('public.give_agent_look(uuid,uuid,boolean,text,bigint)') is not null,
 'nothing_dropped',to_regclass('public.agent_profiles') is not null
  and (select count(*)=1 from pg_attribute where attrelid='public.hermes_agents'::regclass and attname='template' and not attisdropped)
);
