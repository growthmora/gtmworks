-- Card aging's kept style for the boards made before 0020 (#1857): 0020's own backfill ran under the boards' forced
-- policies with no Company set, so it saw no board, and a board on "wear" kept the default "fade" as its style. As the
-- tables' owner, this reads every Company's boards, with the policies' forcing lifted inside the migration's own
-- transaction and put back before it ends (as 0013_card_actions.sql does). A board whose Card aging is on keeps its
-- setting as its style; one whose Card aging is off keeps the style it has.
alter table plan_board.boards no force row level security;
update plan_board.boards set aging_style=card_aging where card_aging<>'off' and aging_style<>card_aging;
alter table plan_board.boards force row level security;
