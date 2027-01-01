-- #5841: a rule sends a card's content to its board's reviewer, and says what it could not send and why.
-- staged: it adds a column that may be empty and a new kind beside the ones the version before writes. That version runs
-- the rules it knows as it did, and its lines of the log say nothing in the column. No card is moved, and no rule,
-- submission or answer is read or changed.

-- What a run's `why` is about, when it names one thing: the channel with no text, the file that is gone.
alter table plan_board.rule_runs add column about jsonb check (about is null or jsonb_typeof(about)='object');

-- The activity's kinds (contract.mjs activityKinds holds the same list): 0051_content_channels's, and a card a rule was to
-- send to the reviewer and did not.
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
 'board.schedule_list','card.content_held','card.content_released','card.piece_joined','card.piece_left',
 'card.content_written','card.content_unsent'));
