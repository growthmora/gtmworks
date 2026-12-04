-- #705: the board's archive list was read a page at a time through archived_card_list and counted through
-- archived_card_count. Both were dropped with the old board by 20270609000001_old_board_dropped_cutover.sql (#1296),
-- whose own check proves the old board gone; this checks they are gone.
select json_build_object(
 'old_board_dropped',to_regprocedure('public.archived_card_list(uuid,text,uuid,bigint,timestamptz,bigint,integer)') is null
  and to_regprocedure('public.archived_card_count(uuid)') is null
);
