-- #1030: the switches to do are kept where no person reads them, the worker alone lists and records them, and the
-- running Routines have their own list. Nothing of Good morning's machinery is dropped.
select json_build_object(
 'guarded',(select relrowsecurity from pg_class where oid='public.good_morning_switches'::regclass),
 'worker_only',has_function_privilege('service_role','public.good_morning_switch_work()','execute')
  and has_function_privilege('service_role','public.record_good_morning_switch(uuid)','execute')
  and has_function_privilege('service_role','public.routine_agents()','execute')
  and not has_function_privilege('authenticated','public.good_morning_switch_work()','execute')
  and not has_function_privilege('authenticated','public.record_good_morning_switch(uuid)','execute')
  and not has_function_privilege('authenticated','public.routine_agents()','execute'),
 'kept',to_regclass('public.good_mornings') is not null and to_regclass('public.good_morning_results') is not null
  and to_regclass('public.agent_morning_leases') is not null and to_regclass('public.routine_results') is not null
  and to_regprocedure('public.good_morning_work()') is not null and to_regprocedure('public.good_morning_agents(uuid)') is not null
);
