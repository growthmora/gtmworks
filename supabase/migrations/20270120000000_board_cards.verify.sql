-- The board's read and a Card's crew this checked were dropped by 20270609000001_old_board_dropped_cutover.sql (#1296),
-- whose own check proves them gone.
select json_build_object('old_board_dropped',to_regprocedure('public.board_cards(uuid)') is null and to_regclass('public.work_cards') is null
 and not exists(select 1 from pg_proc where pronamespace='public'::regnamespace and proname='crew'));
