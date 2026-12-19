-- #3703: a comment's reaction is any emoji the page's full grid offers (the quick eight and the editor's named emoji,
-- comments.mjs `reactions`), not only the eight of 0012_comments_watching.sql. The store checks the set; the database
-- keeps each one a short text with no space, as an emoji is.
alter table plan_board.comment_reactions drop constraint comment_reactions_emoji_check;
alter table plan_board.comment_reactions add constraint comment_reactions_emoji_check check (char_length(emoji) between 1 and 8 and emoji !~ '\s');
comment on table plan_board.comment_reactions is 'The emoji each person reacted to a Plan card''s comment with, one of the set the page offers (#1376, #3703).';
