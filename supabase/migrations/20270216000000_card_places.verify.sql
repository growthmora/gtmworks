-- The Cards' places and their placing functions this checked were dropped by 20270609000001_old_board_dropped_cutover.sql
-- (#1296), whose own check proves them gone.
select json_build_object('old_board_dropped',to_regclass('public.work_cards') is null and to_regprocedure('public.work_card_place()') is null
 and to_regprocedure('public.place_work_card(uuid,bigint,text,bigint,text)') is null);
