-- #1788: a comment copied with its Plan card keeps its text and names its original author. The copy is written by the
-- person who made the copy, at the copy's time (0012_comments_watching.sql): these columns name the author whose comment
-- it copies, read by the page beside it. An imported comment's author may be a name alone (author_name, 0022_board_import.sql),
-- and an Agent's comment names the Agent rather than the person it acted for (#1384). The copy's order among the comments it
-- came with is kept too, as all copies are made at one time.
alter table plan_board.comments add column copied_from uuid,
 add column copied_from_agent uuid,
 add column copied_from_name text check (copied_from_name=btrim(copied_from_name) and char_length(copied_from_name) between 1 and 120),
 add column copied_order integer;
comment on column plan_board.comments.copied_from is 'The person whose comment a copied Plan card''s comment copies (#1788), named beside it; the copy itself is written by the person who made the copy, at the copy''s time.';
comment on column plan_board.comments.copied_from_agent is 'The Agent whose comment a copied Plan card''s comment copies (#1788), when its author was an Agent; copied_from then names the person it acted for.';
comment on column plan_board.comments.copied_from_name is 'The name of a copied comment''s author when no person or Agent of gtmworks stands behind it, as an imported comment keeps it (#1788).';
comment on column plan_board.comments.copied_order is 'Where a copied comment stood among the comments its Plan card was copied with (#1788), so their order is kept though they are all written at the copy''s time.';
