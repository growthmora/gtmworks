-- #767: a Conversation's stamp was for its person only. conversation_stamp was dropped with the old board by
-- 20270609000001_old_board_dropped_cutover.sql (#1296), whose own check proves the old board gone; this checks it is gone.
select json_build_object('conversation_stamp_dropped',to_regprocedure('public.conversation_stamp(uuid)') is null);
