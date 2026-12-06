-- The open card's actions menu (#1379, spec #1365 stories 53 to 56): a Plan card's number on its board, whether it is a
-- template, the card a mirror shows, people's votes on a card, and whether a board has Voting on. Every row carries its
-- Company and the forced policy of 0002_lists_cards_activity.sql; a person is named by their id in gtmworks
-- (plan_board.people).

-- A card's number on its board (its short number, shared as "#12"): the board counts the cards made on it, and each new
-- card, or one that comes from another board, takes the next. A number is never given twice on a board.
alter table plan_board.boards add column cards_numbered integer not null default 0 check (cards_numbered>=0);
alter table plan_board.cards add column number integer check (number>0);
create function plan_board.number_card() returns trigger language plpgsql as $$
begin
 if tg_op='INSERT' or new.board_id<>old.board_id then
  update plan_board.boards set cards_numbered=cards_numbered+1 where id=new.board_id returning cards_numbered into new.number;
 end if;
 return new;
end $$;
create trigger cards_number before insert or update of board_id on plan_board.cards for each row execute function plan_board.number_card();
-- The cards made before this migration are numbered in the order they were made, on each board. Only here, as the owner
-- of these tables, does the migration read across Companies, with the policies' forcing lifted inside its own
-- transaction and put back before it ends.
alter table plan_board.cards no force row level security;
alter table plan_board.boards no force row level security;
update plan_board.cards c set number=n.number from (select id,row_number() over (partition by board_id order by created_at,id) as number from plan_board.cards) n where c.id=n.id;
update plan_board.boards b set cards_numbered=coalesce((select max(number) from plan_board.cards c where c.board_id=b.id),0);
alter table plan_board.cards force row level security;
alter table plan_board.boards force row level security;
alter table plan_board.cards alter column number set not null;
alter table plan_board.cards add constraint cards_number unique (board_id,number);

-- A template card (story 54): a card people make other cards from. It carries the template badge on its front.
alter table plan_board.cards add column template boolean not null default false;

-- A mirror card: a card on a board that shows another card of the Company, live, to whoever may see that card's board,
-- and to nobody else. It has no name, members, labels or dates of its own; deleting the card it shows takes it too.
alter table plan_board.cards add constraint cards_id_company unique (id,company_id);
alter table plan_board.cards add column mirror_of uuid;
alter table plan_board.cards add constraint cards_mirror_of foreign key (mirror_of,company_id) references plan_board.cards(id,company_id) on delete cascade;
alter table plan_board.cards alter column name drop not null;
alter table plan_board.cards add constraint cards_mirror_named check ((name is null)=(mirror_of is not null));
alter table plan_board.cards add constraint cards_mirror_bare check (mirror_of is null or (due_at is null and start_at is null and not template));
create index cards_mirror on plan_board.cards(mirror_of) where mirror_of is not null;

-- Whether a board has Voting on (story 56). The board features panel switches it (#1386); until then every board has it.
alter table plan_board.boards add column voting boolean not null default true;

-- A person's vote on a card: one each. Votes follow a card to another board, and go with it.
create table plan_board.card_votes (
 company_id uuid not null,
 board_id uuid not null,
 card_id uuid not null,
 person_id uuid not null,
 voted_at timestamptz not null default now(),
 primary key (card_id,person_id),
 foreign key (card_id,board_id) references plan_board.cards(id,board_id) on update cascade on delete cascade,
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
alter table plan_board.card_votes enable row level security;
alter table plan_board.card_votes force row level security;
create policy own_company on plan_board.card_votes using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);

-- Every act of the open card is an entry of the board's activity (contract.mjs activityKinds holds the same list): the
-- board menu's (0009_board_menu.sql), the guests' (0010_guests.sql), the attachments' (0011_attachments.sql), the comments' (0012_comments_watching.sql) and the card's
-- actions'.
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
 'card.template','card.merged','card.voted','card.unvoted'));
