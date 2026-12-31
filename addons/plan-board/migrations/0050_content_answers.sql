-- #5838, #5839: a board's own reasons for its reviewer's answers, and an answer's comments on exact parts of a piece
-- (store/content-reasons.mjs, store/content-comments.mjs).
-- staged: it adds nullable columns no older version reads, beside the ones it writes.
-- No board, card or answer is changed: a board keeps the ready-made reasons until someone changes its list, an answer given
-- before names them as it did, and no answer has a comment. A channel's platform (#5837) is one more word of `channels`.

-- The reasons in the order they are offered, [{id, words}]: a ready-made one is its key, with no words until it is renamed.
alter table plan_board.boards add column content_reasons jsonb;
alter table plan_board.boards add constraint boards_content_reasons_list check (jsonb_typeof(content_reasons)='array' and jsonb_array_length(content_reasons)<=30);
comment on column plan_board.boards.content_reasons is 'The board''s own list of reasons its reviewer may choose, null while it is the ready-made one (#5838).';

-- What an answer keeps: its reasons' words as they were (`reasons` holds their ids), null on one given before; and its comments,
-- each {channel, note} with {quote, start} of the channel's text, or {attachment, name} and {x, y} of a picture or {second} of a video.
alter table plan_board.content_submissions add column reason_words text[];
alter table plan_board.content_submissions add column comments jsonb;
alter table plan_board.content_submissions add constraint content_answer_said check (
 (answer is not null or (reason_words is null and comments is null)) and (reason_words is null or cardinality(reason_words)=cardinality(reasons))
 and (comments is null or (jsonb_typeof(comments)='array' and jsonb_array_length(comments) between 1 and 50)));
comment on column plan_board.content_submissions.reason_words is 'The words of the answer''s reasons as the reviewer chose them, whatever the board''s list says since (#5838).';
comment on column plan_board.content_submissions.comments is 'The reviewer''s comments on exact parts of the submission, in their order (#5839).';
