-- The Card moves table and its undo functions this checked were dropped by 20270609000001_old_board_dropped_cutover.sql
-- (#1296), whose own check proves them gone.
select json_build_object('old_board_dropped',to_regclass('public.work_card_moves') is null and to_regprocedure('public.work_card_moved()') is null
 and to_regprocedure('public.undo_work_card_move(uuid,bigint)') is null and to_regprocedure('public.work_card_latest_move(uuid,bigint)') is null);
