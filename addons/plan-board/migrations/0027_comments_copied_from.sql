-- #1788: a comment copied with its Plan card keeps its text and names the person whose comment it copies. The copy is
-- written by the person who made the copy, at the copy's time (0012_comments_watching.sql): this column names its original
-- author, read by the page beside it. A comment brought in from another product (0022_board_import.sql) with no person
-- behind it copies as one written by the copier with no one named.
alter table plan_board.comments add column copied_from uuid;
comment on column plan_board.comments.copied_from is 'The person whose comment a copied Plan card''s comment copies (#1788), named beside it; the copy itself is written by the person who made the copy, at the copy''s time.';
