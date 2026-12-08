-- The old board's Card table this checked was dropped by 20270609000001_old_board_dropped_cutover.sql (#1296), whose own
-- check proves it gone.
-- What this checked of a Conversation's Run was removed by 20270621015111_conversation_runs_removed_cutover.sql (#1511),
-- whose own check proves it gone.
select json_build_object(
 'indexed',to_regclass('public.conversations_agent') is not null
);
