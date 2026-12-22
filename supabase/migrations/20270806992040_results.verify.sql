-- #99204 (lab): results are reached through functions alone; a person's functions check the person, and the one that
-- takes an actor is nobody's to call.
select json_build_object(
 'tables_private',(select bool_and(relrowsecurity and not has_table_privilege('authenticated',oid,'select') and not has_table_privilege('anon',oid,'select')) from pg_class where oid in ('public.results'::regclass,'public.result_keeps'::regclass,'public.result_goals'::regclass)),
 'members_reach',(select bool_and(has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute')) from pg_proc where pronamespace='public'::regnamespace and proname in ('results_read','results_save','results_undo','result_goals_save')),
 'service_only',(select bool_and(has_function_privilege('service_role',oid,'execute') and not has_function_privilege('authenticated',oid,'execute')) from pg_proc where pronamespace='public'::regnamespace and proname in ('agent_results_read','agent_results_save')),
 'actors_closed',(select bool_and(not has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('service_role',oid,'execute')) from pg_proc where pronamespace='public'::regnamespace and proname in ('results_put','results_json'))
);
