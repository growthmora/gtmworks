-- A mirror's card.created entry kept the id of the card it shows in after.mirrorOf (#1688), and the entry is read by
-- everyone on the mirror's board, who may not read that card's board: several hidden mirrors could be told to show one
-- card. It keeps a marker, true, that names no card, as a new entry does. The tables' forced policies are lifted for the
-- rows of every Company, as 0021_aging_style_backfill.sql does, and put back before this ends.
alter table plan_board.activity no force row level security;
update plan_board.activity set after=jsonb_set(after,'{mirrorOf}','true'::jsonb)
 where kind='card.created' and jsonb_typeof(after->'mirrorOf')='string';
alter table plan_board.activity force row level security;
