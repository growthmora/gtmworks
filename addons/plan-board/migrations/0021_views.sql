-- A board's views (#1387, spec #1365 story 68): the view each person last left a Plan board in, theirs alone, kept with
-- when they last opened it (0019_home.sql), so the board opens in that view on any device they sign in from. Null is the
-- Board view, as every board opens until the person chooses another. About people: how a person looks at their work (ADR
-- 0045). The Timeline, Dashboard and Map views add their names here as they are built.
alter table plan_board.board_views add column view text check (view in ('board','table','calendar'));
comment on table plan_board.board_views is 'The Plan boards each person opened lately, theirs alone, so their Home shows the boards they recently viewed, the latest first (#1395), and the view each last left a board in (#1387): who looked at which board, when and how, about people (ADR 0045).';
