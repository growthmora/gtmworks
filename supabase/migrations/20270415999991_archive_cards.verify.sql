-- #670: an archived Card was a time and a person on it, read through archived_cards. The old board's table and its
-- functions were dropped by 20270609000001_old_board_dropped_cutover.sql (#1296), whose own check proves them gone;
-- this checks they are gone.
select json_build_object(
 'old_board_dropped',to_regclass('public.work_cards') is null
  and to_regprocedure('public.archived_cards(uuid)') is null
  and to_regprocedure('public.channel_board_card(uuid)') is null
);
