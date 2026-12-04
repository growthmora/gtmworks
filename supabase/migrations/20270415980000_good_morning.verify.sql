-- #183: the worker alone records a morning and opens its Conversations; a Member reads the results of the Agents they see.
-- The old board's functions this checked were dropped by 20270609000001_old_board_dropped_cutover.sql (#1296), whose own
-- check proves them gone.
select json_build_object(
 'worker_only',not has_function_privilege('authenticated','public.good_morning_work()','execute')
  and not has_function_privilege('authenticated','public.good_morning_agents(uuid)','execute'),
 'waits_under_member_policies',not has_schema_privilege('authenticated','public','create'),
 'results_by_agent',exists(select 1 from pg_policies where schemaname='public' and tablename='good_morning_results' and qual like '%can_see_agent%'),
 'one_morning_a_member',exists(select 1 from pg_indexes where schemaname='public' and indexname='conversations_one_good_morning'),
 'rls',(select bool_and(relrowsecurity) from pg_class where relnamespace='public'::regnamespace and relname in ('good_mornings','good_morning_results'))
);
