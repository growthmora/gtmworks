-- The stages and their column guard this checked were dropped by 20270609000001_old_board_dropped_cutover.sql (#1296),
-- whose own check proves them gone.
select json_build_object('old_board_dropped',to_regclass('public.work_stages') is null and to_regprocedure('public.work_stage_place()') is null);
