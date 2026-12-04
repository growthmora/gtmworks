-- #367: the Card's read rule and the rule every row written on a Card asked both followed the Card's own Agent as well as
-- its chat's. The old board's table, its policy and can_see_card were dropped by
-- 20270609000001_old_board_dropped_cutover.sql (#1296), whose own check proves them gone; this checks they are gone.
select json_build_object(
 'old_board_dropped',to_regclass('public.work_cards') is null
  and to_regprocedure('public.can_see_card(uuid,bigint)') is null
);
