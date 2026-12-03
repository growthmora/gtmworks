-- #1091 removed work_defaults. The old board's stages, cards and column functions this checked were dropped by
-- 20270609000001_old_board_dropped_cutover.sql (#1296), whose own check proves them gone.
select json_build_object(
 'work_defaults_removed_by_1091',to_regprocedure('public.work_defaults()') is null
);
