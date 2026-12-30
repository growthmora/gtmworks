-- #5555: a Plan card's finished content, submitted for its board's reviewer to answer one piece at a time (store/content.mjs).
-- staged: it adds two tables, two triggers and new kinds beside the ones the version before writes.
-- No board and no card is changed: a board has no reviewer until its Admin names one.

-- The one person who answers a board's content, one of its members: taken off the board, they are its reviewer no more.
create table plan_board.content_reviewers (
 board_id uuid primary key,
 company_id uuid not null,
 person_id uuid not null,
 named_by uuid not null,
 named_at timestamptz not null default now(),
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade,
 foreign key (board_id,person_id) references plan_board.members(board_id,person_id) on delete cascade
);
create index content_reviewers_person on plan_board.content_reviewers(company_id,person_id);
comment on table plan_board.content_reviewers is 'The person a Plan board''s Admin named to answer the content its team submits, one for each board (#5555): who does what on a board, about people (ADR 0033).';

-- Each time a card's content was submitted, as it was then, and the one answer the reviewer gave that version.
create table plan_board.content_submissions (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 card_id uuid not null references plan_board.cards(id) on delete cascade,
 version integer not null check (version>0),
 -- Each channel in its order: {name, text, attachments: [the ids of the card's attachments, in their order]}.
 channels jsonb not null check (jsonb_typeof(channels)='array' and jsonb_array_length(channels) between 1 and 10),
 -- Every attachment the channels name, for the trigger below.
 attachments uuid[] not null default '{}',
 checked_by text not null check (checked_by=btrim(checked_by) and char_length(checked_by) between 1 and 200),
 submitted_by uuid not null,
 submitted_at timestamptz not null default now(),
 withdrawn_by uuid,
 withdrawn_at timestamptz,
 -- When the card's description or one of the submitted attachments changed after it was submitted, or the card was
 -- archived while it waited.
 changed_at timestamptz,
 answer text check (answer in ('accepted','changes','rejected')),
 -- What the reviewer gave with it, both optional whatever the answer.
 reasons text[] not null default '{}',
 note text check (char_length(note) between 1 and 4000),
 answered_by uuid,
 answered_at timestamptz,
 -- A rejected card may be submitted again once the reviewer allows it.
 allowed_by uuid,
 allowed_at timestamptz,
 unique (card_id,version),
 constraint content_answer_whole check ((answer is null)=(answered_by is null) and (answer is null)=(answered_at is null)
  and (answer is not null or (note is null and reasons='{}'))),
 constraint content_allowed_rejected check (allowed_at is null or answer='rejected')
);
create index content_submissions_waiting on plan_board.content_submissions(company_id,submitted_at)
 where answer is null and withdrawn_at is null and changed_at is null;
comment on table plan_board.content_submissions is 'Each time a Plan card''s finished content was submitted to its board''s reviewer, with each channel''s text and attachments as submitted, who checked it, and the answer the reviewer gave that version (#5555): what a person was asked to look at and what they answered, about people (ADR 0033).';

do $$
declare one text;
begin
 foreach one in array array['content_reviewers','content_submissions'] loop
  execute format('alter table plan_board.%I enable row level security',one);
  execute format('alter table plan_board.%I force row level security',one);
  execute format('create policy own_company on plan_board.%I using (company_id=nullif(current_setting(''plan_board.company'',true),'''')::uuid)
   with check (company_id=nullif(current_setting(''plan_board.company'',true),'''')::uuid)',one);
 end loop;
end $$;

-- A submission is of the content as it was: the card's description changed, or an attachment it holds deleted, moved to
-- another card or given another file, marks it changed, in the same transaction and whoever does it (a person, an Agent, a
-- rule, an Undo, a merge), so no write can forget to. Changed back, it is still to be submitted again.
create function plan_board.content_text_changed() returns trigger language plpgsql as $$
begin
 update plan_board.content_submissions set changed_at=now() where card_id=new.id and changed_at is null;
 return null;
end $$;
create trigger content_text_changes after update of description on plan_board.cards for each row
 when (old.description is distinct from new.description) execute function plan_board.content_text_changed();
-- A card archived ends the wait of the submission it had, for good: restored, it is submitted again. One already answered or
-- taken back is what it was.
create function plan_board.content_card_archived() returns trigger language plpgsql as $$
begin
 update plan_board.content_submissions set changed_at=now() where card_id=new.id and changed_at is null and answer is null and withdrawn_at is null;
 return null;
end $$;
create trigger content_card_archives after update of archived_at on plan_board.cards for each row
 when (old.archived_at is null and new.archived_at is not null) execute function plan_board.content_card_archived();
create function plan_board.content_file_changed() returns trigger language plpgsql as $$
begin
 update plan_board.content_submissions set changed_at=now() where card_id=old.card_id and changed_at is null and old.id=any(attachments);
 return null;
end $$;
create trigger content_file_goes after delete on plan_board.attachments for each row execute function plan_board.content_file_changed();
create trigger content_file_changes after update of card_id,file,url on plan_board.attachments for each row
 when (old.card_id is distinct from new.card_id or old.file is distinct from new.file or old.url is distinct from new.url)
 execute function plan_board.content_file_changed();

-- The activity's kinds (contract.mjs activityKinds holds the same list): 0025_automation_kinds's, and the content's.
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
 'board.content_reviewer','card.content_submitted','card.content_withdrawn','card.content_answered','card.content_allowed'));

-- The notifications' kinds (store/notifications.mjs noteKinds): 0026_agent_answered's, and the submitter's of an answer.
alter table plan_board.notifications drop constraint notifications_kind_check;
alter table plan_board.notifications add constraint notifications_kind_check check (kind in ('mentioned','addedToCard','removedFromCard','itemAssigned','commented','cardAdded','cardMoved',
 'cardArchived','cardRestored','cardCompleted','dueChanged','attachmentAdded','addedToBoard','boardRole','dueSoon','itemDueSoon',
 'reacted','cardRenamed','cardDescribed','dueRemoved','memberAddedToCard','memberRemovedFromCard','itemChecked','itemUnchecked',
 'itemDueChanged','listAdded','listArchived','listRestored','removedFromBoard','joinAsked','memberJoined','boardClosed','boardReopened',
 'boardVisibility','agentAnswered','contentAnswered'));
