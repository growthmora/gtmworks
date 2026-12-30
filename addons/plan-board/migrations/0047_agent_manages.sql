-- #5563 (ADR 0106): a board's Admin lets one Agent manage one board's lists, its own buttons and rules, and how it shows.
-- staged: it adds columns no older version reads, and widens the kinds and the reasons beside the ones it writes.
-- No Agent is given it here, and no board, list, card, rule or setting is changed.

-- The permission is kept with the Agent's member row on that board, with who gave it and when, so it holds for one Agent
-- on one board and ends with the row; only a Member has it (store/managing.mjs, which alone gives it, to an Agent alone).
alter table plan_board.members add column manages_since timestamptz, add column manages_by uuid;
alter table plan_board.members add constraint members_manages_whole check ((manages_since is null)=(manages_by is null) and (manages_since is null or role='member'));
comment on column plan_board.members.manages_since is 'Since when this Agent manages the board (#5563), null while it does not.';
comment on column plan_board.members.manages_by is 'The board Admin who let the Agent manage the board (#5563).';

-- A rule an Agent made runs as that Agent, and stops once it no longer manages the board, removed from the Company or not.
alter table plan_board.rules add column by_agent boolean not null default false;
alter table plan_board.rules drop constraint rules_stopped_check;
alter table plan_board.rules add constraint rules_stopped_check check (stopped in ('leftBoard','leftCompany','agentNotManager'));
-- Whom the rule ran as, for the log, which names them after an Admin became the rule's maker; null on an older line.
alter table plan_board.rule_runs add column maker uuid;

-- The activity's kinds (contract.mjs activityKinds holds the same list): 0046_content's, and the permission given and taken back.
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
 'member.manages_given','member.manages_taken'));
