-- A board brought in from another board product's export (#1398, spec #1365 stories 99 to 101): an Administrator gives
-- the export and matches each of its people to a Member of the Company, a Guest the import invites, or a name only; the
-- board is written as a new Plan board, and what came in and what did not is its report. Its attachments' files are
-- fetched afterwards by gtmworks's gate with a key the Administrator gives once, which is kept nowhere (contract.mjs).

-- The report of a board's import: counts in and out of each part, and each part that did not come in or came in changed,
-- with why. Read by the Company's Administrators; updated as each attachment's file comes in or is given up.
create table plan_board.imports (
 board_id uuid primary key,
 company_id uuid not null,
 made_by uuid not null,
 made_at timestamptz not null default now(),
 report jsonb not null check (jsonb_typeof(report)='object'),
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
comment on table plan_board.imports is 'The report of a Plan board brought in from another product''s export (#1398): who brought it in, when, and what came in and what did not, with why.';

-- An imported attachment whose file is still at its source: the import it belongs to (`import_id`, which stays its own
-- when its card moves to another board, `board_id`), the address it is fetched from (an https address on the export's
-- own origin), the cover the card takes once the file is an image, and why the last try did not bring it in, when the
-- source refused the key or did not answer, so it is tried again. The attachment is a link to that address until its
-- file comes in; its row here goes when the file comes in or cannot ever come in.
create table plan_board.import_files (
 attachment_id uuid primary key references plan_board.attachments(id) on delete cascade,
 import_id uuid not null references plan_board.imports(board_id) on delete cascade,
 company_id uuid not null,
 board_id uuid not null,
 card_id uuid not null,
 source text not null check (source ~ '^https://[^\s]+$' and char_length(source)<=2048),
 cover text check (cover in ('half','full')),
 failed text check (failed in ('refused','unavailable')),
 foreign key (card_id,board_id) references plan_board.cards(id,board_id) on update cascade on delete cascade,
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
create index import_files_import on plan_board.import_files(import_id);
create index import_files_board on plan_board.import_files(board_id);
comment on table plan_board.import_files is 'An imported Plan card attachment whose file is still to be fetched from its source by the gate (#1398), and the cover it makes.';

-- A Plan card's people the import invited as Guests, who are put on it once they arrive by the invitation (guests.mjs).
create table plan_board.import_card_guests (
 link_id uuid not null,
 company_id uuid not null,
 board_id uuid not null,
 card_id uuid not null,
 primary key (link_id,card_id),
 foreign key (card_id,board_id) references plan_board.cards(id,board_id) on update cascade on delete cascade,
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
comment on table plan_board.import_card_guests is 'The Plan cards an imported board''s Guest is put on once they arrive by the invitation the import made (#1398).';

-- A comment brought in keeps its author: a person of the Company, or, for someone matched to a name only, their name with
-- no person behind it; for a Guest the import invited, their name until they arrive by the invitation (author_link),
-- when the comment becomes theirs.
alter table plan_board.comments alter column person_id drop not null,
 add column author_name text check (author_name=btrim(author_name) and char_length(author_name) between 1 and 120),
 add column author_link uuid,
 add constraint comments_author check (person_id is not null or author_name is not null),
 add constraint comments_waiting check (author_link is null or (person_id is null and author_name is not null));
create index comments_author_link on plan_board.comments(author_link) where author_link is not null;

do $$
declare t text;
begin
 foreach t in array array['imports','import_files','import_card_guests'] loop
  execute format('alter table plan_board.%I enable row level security',t);
  execute format('alter table plan_board.%I force row level security',t);
  execute format($p$create policy own_company on plan_board.%I using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
   with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)$p$,t);
 end loop;
end $$;

-- Bringing a board in is the new board's first activity entry.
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
 'board.imported'));
