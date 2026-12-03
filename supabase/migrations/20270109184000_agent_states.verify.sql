-- The Agent states read this checked was dropped by 20270609000001_old_board_dropped_cutover.sql (#1296), whose own check
-- proves it gone.
select json_build_object('old_board_dropped',to_regprocedure('public.agent_states(uuid)') is null);
