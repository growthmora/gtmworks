-- The approval steps, the board's stages and the decision this checked were dropped by
-- 20270609000001_old_board_dropped_cutover.sql (#1296), whose own check proves them gone.
select json_build_object('old_board_dropped',to_regclass('public.approval_steps') is null and to_regclass('public.work_stages') is null and to_regprocedure('public.decide_approval(uuid,bigint,text,text,boolean,boolean)') is null);
