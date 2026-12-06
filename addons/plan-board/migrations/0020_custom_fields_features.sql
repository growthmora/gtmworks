-- Board features and Custom Fields (#1386, spec #1365 stories 20 and 48). Every row carries its Company and the forced
-- policy of 0002_lists_cards_activity.sql; a person is named by their id in gtmworks (plan_board.people).

-- A board's features, each turned on or off by its Admins in the board features panel: Custom Fields, Voting (its column
-- is 0013_card_actions.sql's), Card aging (on while its setting, 0009_board_menu.sql's card_aging, is not 'off'), the
-- calendar link (Calendar sync) and the Map. A board keeps what it had: Voting and Calendar sync stay on, Custom Fields
-- and the Map start off. A feature turned off keeps what it holds, offered nowhere on the board until it is on again.
alter table plan_board.boards add column custom_fields boolean not null default false;
alter table plan_board.boards add column calendar_sync boolean not null default true;
alter table plan_board.boards add column map boolean not null default false;
-- Card aging's style, kept while Card aging is off so that it comes back as it was when turned on again: card_aging is
-- 'off' or this style.
alter table plan_board.boards add column aging_style text not null default 'fade' check (aging_style in ('fade','wear'));
update plan_board.boards set aging_style=card_aging where card_aging<>'off';

-- A board's Custom Fields, in their order: each of one kind, kept from when it is made, and shown on its cards' fronts
-- or not. A dropdown's options are rows of their own, in their order, each with one of the labels' colours or none.
create table plan_board.custom_fields (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 board_id uuid not null,
 name text not null check (name=btrim(name) and char_length(name) between 1 and 100),
 kind text not null check (kind in ('text','number','date','checkbox','dropdown')),
 position double precision not null check (position>0 and position<'infinity'),
 on_front boolean not null default false,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 unique (id,board_id),
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
create index custom_fields_board on plan_board.custom_fields(board_id,position);

create table plan_board.custom_field_options (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 field_id uuid not null references plan_board.custom_fields(id) on delete cascade,
 name text not null check (name=btrim(name) and char_length(name) between 1 and 100),
 colour text,
 position double precision not null check (position>0 and position<'infinity'),
 created_at timestamptz not null default now(),
 unique (id,field_id)
);
create index custom_field_options_field on plan_board.custom_field_options(field_id,position);

-- A Plan card's value of one of its board's Custom Fields: one value of the field's kind. A ticked checkbox is a value;
-- an empty one is none. A card that goes to another board leaves its values behind, before it goes (the trigger), as
-- that board's fields are its own; a field or an option deleted takes its values with it.
create table plan_board.card_field_values (
 company_id uuid not null,
 board_id uuid not null,
 card_id uuid not null,
 field_id uuid not null,
 text_value text check (text_value=btrim(text_value) and char_length(text_value) between 1 and 1000),
 number_value numeric check (abs(number_value)<1e15),
 date_value timestamptz,
 checked boolean check (checked),
 option_id uuid,
 set_by uuid not null,
 set_at timestamptz not null default now(),
 primary key (card_id,field_id),
 check (num_nonnulls(text_value,number_value,date_value,checked,option_id)=1),
 foreign key (card_id,board_id) references plan_board.cards(id,board_id) on update cascade on delete cascade,
 foreign key (field_id,board_id) references plan_board.custom_fields(id,board_id) on delete cascade,
 foreign key (option_id,field_id) references plan_board.custom_field_options(id,field_id) on delete cascade
);
create index card_field_values_field on plan_board.card_field_values(field_id);
create function plan_board.card_leaves_fields() returns trigger language plpgsql as $$
begin
 delete from plan_board.card_field_values where card_id=old.id;
 return new;
end $$;
create trigger cards_leave_fields before update of board_id on plan_board.cards for each row when (old.board_id is distinct from new.board_id)
 execute function plan_board.card_leaves_fields();

do $$
declare t text;
begin
 foreach t in array array['custom_fields','custom_field_options','card_field_values'] loop
  execute format('alter table plan_board.%I enable row level security',t);
  execute format('alter table plan_board.%I force row level security',t);
  execute format($p$create policy own_company on plan_board.%I using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
   with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)$p$,t);
 end loop;
end $$;

-- Every change is an entry of the board's activity (contract.mjs activityKinds holds the same list): 0015_backgrounds.sql's
-- kinds, a feature turned on or off, a Custom Field made, changed, moved and deleted, and a card's value set, changed and
-- cleared.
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
 'board.feature','field.created','field.changed','field.moved','field.deleted','card.field_set','card.field_changed','card.field_cleared'));

-- Each table's reason, beside the tables it made (#1821).
comment on table plan_board.custom_fields is 'A Plan board''s Custom Fields, each of one of five kinds, in the order people put them and shown on card fronts or not (#1386): how people track their own facts on their cards.';
comment on table plan_board.custom_field_options is 'The options of a Plan board''s dropdown Custom Field, each with its colour or none, in their order (#1386).';
comment on table plan_board.card_field_values is 'A Plan card''s value of each of its board''s Custom Fields, with who set it and when (#1386).';
