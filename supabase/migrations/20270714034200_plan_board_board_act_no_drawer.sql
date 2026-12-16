-- #3420 (spec #3413): Create board with AI was asked on the person's own Drawer (20270702024510_plan_board_board_act.sql),
-- the one board surely theirs. The Drawer leaves the Plan board, so a board act names no board: there is none yet. A board
-- act asked before keeps the board it named; any other act still names its board.
alter table public.plan_board_acts alter column board_id drop not null;
alter table public.plan_board_acts add constraint plan_board_acts_board check (board_id is not null or act='board');
