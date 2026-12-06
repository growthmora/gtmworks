-- Board templates, board collections and the calendar link (#1383, spec #1365 stories 13, 23 and 24). Made by the Add-on's
-- own role in its own schema, as 0005 to 0013 were; every row carries its Company and the forced policy of
-- 0002_lists_cards_activity.sql; a person is named by their id in gtmworks (plan_board.people). The new tables are on
-- supabase/register.json under the Add-on.

-- A template board (story 13): a board people make other boards from. Its Admins make it one and turn it back; it is
-- listed in the Company's gallery of templates, not among its boards.
alter table plan_board.boards add column template boolean not null default false;

-- A board collection (story 23): a name the Company's Members group boards under. A board is in any number of them;
-- deleting a collection deletes no board, and a board deleted leaves every collection it was in.
create table plan_board.collections (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 name text not null check (name=btrim(name) and char_length(name) between 1 and 100),
 made_by uuid not null,
 made_at timestamptz not null default now(),
 unique (id,company_id)
);
create index collections_company on plan_board.collections(company_id,name);
create table plan_board.collection_boards (
 company_id uuid not null,
 collection_id uuid not null,
 board_id uuid not null,
 added_by uuid not null,
 added_at timestamptz not null default now(),
 primary key (collection_id,board_id),
 foreign key (collection_id,company_id) references plan_board.collections(id,company_id) on delete cascade,
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
create index collection_boards_board on plan_board.collection_boards(board_id);

-- A person's calendar link to a board (story 24): one each, its id named in the link with a mark of the install's gate
-- key (routes/calendar.mjs), so nothing here opens the feed. Regenerated, the row is made again under a new id, and the
-- old link answers nothing at once; switched off, the row goes.
create table plan_board.calendar_links (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 board_id uuid not null,
 person_id uuid not null,
 made_at timestamptz not null default now(),
 unique (board_id,person_id),
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
do $$ declare t text; begin
 foreach t in array array['collections','collection_boards','calendar_links'] loop
  execute format('alter table plan_board.%I enable row level security',t);
  execute format('alter table plan_board.%I force row level security',t);
  execute format($p$create policy own_company on plan_board.%I using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
   with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)$p$,t);
 end loop;
end $$;

-- A board made a template, or turned back, is an entry of the board's activity (contract.mjs activityKinds holds the
-- same list): every kind of 0013_card_actions.sql and board.template.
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
 'card.template','card.merged','card.voted','card.unvoted','board.template'));
