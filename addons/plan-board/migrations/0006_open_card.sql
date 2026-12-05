-- The open Plan card (#1372, spec #1365 stories 37 to 41): a card's members, a board's labels and the cards they are on,
-- a card's dates (start, due with its time, whether the due date is done, a repeating rule and a reminder before it),
-- the reminders that came due, and each person's colour-blind mode. Every row carries its Company and the same forced
-- policy as 0002_lists_cards_activity.sql (but plan_board.companies, the list of Companies itself, below); a person is named by their id in gtmworks (plan_board.people).

alter table plan_board.cards add constraint cards_id_board unique (id,board_id);

-- A card's dates. A repeating rule and a reminder need a due date; the start is not after the due. Whether the card is
-- complete is 0004_list_menu.sql's `complete`, which the open card sets for its due date.
-- `repeat_zone` is the time zone the rule was set in, whose wall clock the next due date keeps (dates.mjs).
alter table plan_board.cards
 add column start_at timestamptz,
 add column repeat text check (repeat in ('daily','weekly','monthly','yearly')),
 add column repeat_zone text check (char_length(repeat_zone) between 1 and 64),
 add column reminder integer check (reminder in (0,5,10,15,60,120,1440,2880)),
 add constraint cards_due_first check (due_at is not null or (repeat is null and reminder is null)),
 add constraint cards_start_before_due check (start_at is null or due_at is null or start_at<=due_at),
 add constraint cards_repeat_zone check ((repeat is null)=(repeat_zone is null));
-- The cards whose reminder is still to come, for the loop that looks for those due (db.mjs remind).
create index cards_reminder on plan_board.cards(company_id,due_at) where reminder is not null and not complete and archived_at is null;

-- The people on a card: its owners (story 39). They and a card's reminders follow it when its list moves to another
-- board (#1380); its labels are the board's, and db.mjs puts the same ones of the board it moves to on it.
create table plan_board.card_members (
 company_id uuid not null,
 board_id uuid not null,
 card_id uuid not null,
 person_id uuid not null,
 added_by uuid not null,
 added_at timestamptz not null default now(),
 primary key (card_id,person_id),
 foreign key (card_id,board_id) references plan_board.cards(id,board_id) on update cascade on delete cascade,
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);

-- A board's labels (story 40): one of thirty colours (labels.mjs) and a name, which may be empty.
create table plan_board.labels (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 board_id uuid not null,
 name text not null default '' check (name=btrim(name) and char_length(name)<=100),
 colour text not null check (colour ~ '^(green|yellow|orange|red|purple|blue|sky|lime|pink|black)(_subtle|_bold)?$'),
 created_by uuid not null,
 created_at timestamptz not null default now(),
 unique (id,board_id),
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
create index labels_board on plan_board.labels(board_id,created_at);

create table plan_board.card_labels (
 company_id uuid not null,
 board_id uuid not null,
 card_id uuid not null,
 label_id uuid not null,
 added_at timestamptz not null default now(),
 primary key (card_id,label_id),
 foreign key (card_id,board_id) references plan_board.cards(id,board_id) on delete cascade,
 foreign key (label_id,board_id) references plan_board.labels(id,board_id) on delete cascade,
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
create index card_labels_label on plan_board.card_labels(label_id);

-- A reminder that came due (story 41): once for each due date of a card, with the people it is for. It reaches them as
-- a notification once notifications come (#1377); until then it is recorded here.
create table plan_board.reminders (
 id bigint generated always as identity primary key,
 company_id uuid not null,
 board_id uuid not null,
 card_id uuid not null,
 due_at timestamptz not null,
 reminder integer not null,
 people uuid[] not null,
 at timestamptz not null default now(),
 unique (card_id,due_at),
 foreign key (card_id,board_id) references plan_board.cards(id,board_id) on update cascade on delete cascade,
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);

-- A person's own choices on the Plan board: colour-blind mode, which gives every label its hue's pattern too. When they
-- were last set, so erasing a Company's Plan board data takes the choices made before the request (db.mjs erase).
create table plan_board.person_settings (
 company_id uuid not null references public.companies(id) on delete cascade,
 person_id uuid not null,
 colour_blind boolean not null default false,
 set_at timestamptz not null default now(),
 primary key (company_id,person_id)
);

-- The Companies that have Plan boards, by id alone, so the Add-on's own loop (db.mjs remind) visits each in a transaction
-- that names it: the policies let no transaction read across Companies. A board's making adds its Company here, in the
-- database, so a board made by any version of the Add-on is listed.
create table plan_board.companies (
 company_id uuid primary key references public.companies(id) on delete cascade
);
create function plan_board.list_company() returns trigger language plpgsql as $$
begin
 insert into plan_board.companies(company_id) values (new.company_id) on conflict do nothing;
 return new;
end $$;
create trigger boards_list_company after insert on plan_board.boards for each row execute function plan_board.list_company();

-- The boards made before this migration: their Companies are listed, and each board gets the six unnamed labels every
-- board starts with, as recorded. Only here, as the owner of these tables, does the migration read across Companies,
-- with the policies' forcing lifted inside its own transaction and put back before it ends.
alter table plan_board.boards no force row level security;
insert into plan_board.companies(company_id) select distinct company_id from plan_board.boards;
insert into plan_board.labels(company_id,board_id,colour,created_by,created_at)
 select b.company_id,b.id,c.colour,b.made_by,b.made_at+c.n*interval '1 microsecond'
 from plan_board.boards b cross join (values (1,'green'),(2,'yellow'),(3,'orange'),(4,'red'),(5,'purple'),(6,'blue')) c(n,colour);
alter table plan_board.boards force row level security;

alter table plan_board.activity drop constraint activity_kind_check;
alter table plan_board.activity add constraint activity_kind_check check (kind in ('board.created','list.created','list.renamed','list.moved',
 'list.archived','list.restored','card.created','card.moved','card.renamed',
 'list.copied','list.sorted','list.colourChanged','list.collapsed','list.expanded','list.pinned','list.unpinned',
 'list.watched','list.unwatched','list.limitChanged','card.archived',
 'board.visibility','member.added','member.role','member.removed','member.left','member.joined','link.made','link.deleted','join.asked','join.declined',
 'card.member_added','card.member_removed','card.label_added',
 'card.label_removed','label.created','label.changed','label.deleted','card.start_changed','card.due_changed','card.completed',
 'card.repeat_changed','card.reminder_changed','card.repeated'));

do $$ declare t text; begin
 foreach t in array array['card_members','labels','card_labels','reminders','person_settings'] loop
  execute format('alter table plan_board.%I enable row level security',t);
  execute format('alter table plan_board.%I force row level security',t);
  execute format($p$create policy own_company on plan_board.%I using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
   with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)$p$,t);
 end loop;
end $$;
