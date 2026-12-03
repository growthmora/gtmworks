-- The idea's create_work_card overloads and the Card audit this checked were dropped by
-- 20270609000001_old_board_dropped_cutover.sql (#1296), whose own check proves them gone.
select json_build_object('old_board_dropped',to_regprocedure('public.create_work_card(uuid,bigint,text,uuid)') is null
 and to_regprocedure('public.create_work_card(uuid,bigint,text,text,text)') is null and to_regprocedure('public.work_audit()') is null);
