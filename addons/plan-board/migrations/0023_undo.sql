-- Undo, redo and repeat (#1391, spec #1365 story 77): read from the activity record. An act is a person's entries of one
-- transaction on a board (the same person, board and `at`, which is the transaction's own time). Undoing an act writes
-- the change that reverses it, its entries marked `undo` and naming the act they reverse; redoing writes the change that
-- reverses an undo, marked `redo`. Repeating writes an act of its own, unmarked, like any other.
alter table plan_board.activity add column undo text check (undo in ('undo','redo'));
alter table plan_board.activity add column reverses bigint references plan_board.activity(id) on delete set null;
-- A person's own acts on a board, newest first, which Z, Shift+Z and R read.
create index activity_person on plan_board.activity(board_id,person_id,id desc);
create index activity_reverses on plan_board.activity(reverses) where reverses is not null;
