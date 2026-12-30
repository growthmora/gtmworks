-- #5556: what Focus and the Calendar show of a board: its schedule list, a submission on hold, and the cards that are channels of
-- one piece (store/focus.mjs, store/content.mjs, store/pieces.mjs).
-- staged: it adds nullable columns, a view's name and new kinds beside the ones the version before writes.
-- No board and no card is changed: no list is a schedule, nothing is on hold and no two cards are one piece until someone says so.

-- The list a board's Admin named its schedule, by its id: renamed or moved it stays the schedule, and archived it is none.
alter table plan_board.boards add column schedule_list uuid references plan_board.lists(id) on delete set null;
comment on column plan_board.boards.schedule_list is 'The list of the board its Admin named the schedule, whose cards Focus shows as Scheduled and No date (#5556).';

-- A submission the team paused, with why: it waits for no answer until someone takes it off hold.
alter table plan_board.content_submissions add column held_at timestamptz, add column held_by uuid, add column held_reason text,
 add constraint content_held_whole check ((held_at is null)=(held_by is null) and (held_at is null)=(held_reason is null)
  and (held_at is null or (answer is null and withdrawn_at is null)) and char_length(held_reason) between 1 and 1000);
comment on column plan_board.content_submissions.held_reason is 'Why a person or an Agent of the board put the submission on hold (#5556).';

-- The cards of a board that are one piece on several channels have one id here. A card alone with its id is a piece of one.
alter table plan_board.cards add column piece uuid;
create index cards_piece on plan_board.cards(piece) where piece is not null;
comment on column plan_board.cards.piece is 'The piece a card is a channel of, the same on every card of it (#5556): said by a person or an Agent, never read from a title.';

-- Focus is a view a person may leave a board in.
alter table plan_board.board_views drop constraint board_views_view_check;
alter table plan_board.board_views add constraint board_views_view_check check (view in ('board','focus','table','calendar','timeline','dashboard','map'));

-- The activity's kinds (contract.mjs activityKinds holds the same list): 0047_agent_manages's, and Focus's.
alter table plan_board.activity drop constraint activity_kind_check;
alter table plan_board.activity add constraint activity_kind_check check (kind in ('board.created','list.created','list.renamed','list.moved',
 'list.archived','list.restored','card.created','card.moved','card.renamed','list.copied','list.sorted','list.colourChanged',
 'list.collapsed','list.expanded','list.pinned','list.unpinned','list.watched','list.unwatched','list.limitChanged',
 'card.archived','board.visibility','member.added','member.role','member.removed','member.left',
 'member.joined','link.made','link.deleted','join.asked','join.declined',
 'card.member_added','card.member_removed','card.label_added','card.label_removed','label.created','label.changed','label.deleted',
 'card.start_changed','card.due_changed','card.completed','card.repeat_changed','card.reminder_changed','card.repeated',
 'board.renamed','board.described','board.setting','board.closed','board.reopened','board.deleted','board.watched','board.unwatched',
 'checklist.added','checklist.renamed','checklist.moved','checklist.deleted',
 'item.added','item.renamed','item.checked','item.unchecked','item.moved','item.deleted','item.member_changed','item.due_changed','item.converted',
 'card.described','card.file_added',
 'card.restored','card.deleted','guest.invited',
 'card.attachment_added','card.attachment_renamed','card.attachment_deleted','card.cover_changed',
 'card.sticker_placed','card.sticker_moved','card.sticker_removed',
 'comment.added','comment.edited','comment.deleted','comment.reacted','comment.unreacted','card.watched','card.unwatched',
 'card.template','card.merged','card.voted','card.unvoted','board.background','board.template',
 'board.feature','field.created','field.changed','field.moved','field.deleted','card.field_set','card.field_changed','card.field_cleared',
 'board.imported',
 'card.location_set','card.location_removed',
 'rule.made','rule.changed','rule.deleted','rule.stopped',
 'board.content_reviewer','card.content_submitted','card.content_withdrawn','card.content_answered','card.content_allowed',
 'member.manages_given','member.manages_taken',
 'board.schedule_list','card.content_held','card.content_released','card.piece_joined','card.piece_left'));
