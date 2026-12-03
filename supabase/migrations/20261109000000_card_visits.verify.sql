-- The Card visits table and its trigger function this checked were dropped by
-- 20270609000001_old_board_dropped_cutover.sql (#1296), whose own check proves them gone.
select json_build_object('old_board_dropped',to_regclass('public.work_card_visits') is null and to_regprocedure('public.stamp_card_visit()') is null);
