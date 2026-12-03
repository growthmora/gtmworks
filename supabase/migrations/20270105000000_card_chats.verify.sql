-- The Card chat functions this checked were dropped by 20270609000001_old_board_dropped_cutover.sql (#1296), whose own
-- check proves them gone.
select json_build_object('old_board_dropped',to_regprocedure('public.start_card_conversation(uuid,bigint,uuid)') is null and to_regprocedure('public.card_chat_person(uuid,bigint)') is null);
