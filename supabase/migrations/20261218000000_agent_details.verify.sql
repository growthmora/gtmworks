-- The old board's Card table this checked was dropped by 20270609000001_old_board_dropped_cutover.sql (#1296), whose own
-- check proves it gone.
select json_build_object(
 'indexed',to_regclass('public.conversations_agent') is not null,
 'open_run_for_people',has_function_privilege('authenticated','public.agent_open_run(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.agent_open_run(uuid,uuid)','execute')
  and not has_function_privilege('service_role','public.agent_open_run(uuid,uuid)','execute'),
 'open_run_no_text',pg_get_function_result('public.agent_open_run(uuid,uuid)'::regprocedure)='TABLE(started_at timestamp with time zone, my_conversation uuid)',
 'open_run_definer',(select prosecdef and proconfig=array['search_path=""'] from pg_proc where oid='public.agent_open_run(uuid,uuid)'::regprocedure),
 -- Since #883 the open Run is the one a Conversation's row holds (20270430000001), no longer the old record's.
 'open_run_shared_rule',position('open_runs' in pg_get_functiondef('public.agent_open_run(uuid,uuid)'::regprocedure))>0
  and position('can_see_agent' in pg_get_functiondef('public.agent_open_run(uuid,uuid)'::regprocedure))>0
);
