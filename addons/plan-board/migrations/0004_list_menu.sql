-- The list menu (#1380, spec #1365 stories 27 and 28): what people set on a list, and what its menu reads on its cards.
-- Made by the Add-on's own role in its own schema, as 0002 was; the new table is on supabase/register.json under the
-- Add-on.
--
-- A list's colour (one of the Plan board's named colours, or none), whether it is collapsed and whether it is pinned are
-- the list's own, seen alike by everyone on its board; its card limit is a number of open Plan cards, past which the
-- list warns. A Plan card's due date and whether it is complete are read by the list's sort and its "archive completed
-- cards"; the open card sets them (later tickets of #1365).
alter table plan_board.lists
 add column colour text check (colour in ('green','amber','red','violet','blue','sky','teal','rose','indigo','slate')),
 add column collapsed boolean not null default false,
 add column pinned boolean not null default false,
 add column card_limit integer check (card_limit between 1 and 5000);
alter table plan_board.cards
 add column due_at timestamptz,
 add column complete boolean not null default false;

-- A list moved to another board of its Company takes its Plan cards with it: their board follows the list's.
alter table plan_board.cards drop constraint cards_list_id_board_id_fkey;
alter table plan_board.cards add constraint cards_list_id_board_id_fkey
 foreign key (list_id,board_id) references plan_board.lists(id,board_id) on update cascade on delete cascade;

-- Who watches a list: each person their own, for the notifications a later ticket of #1365 sends them.
alter table plan_board.lists add constraint lists_id_company unique (id,company_id);
create table plan_board.list_watchers (
 company_id uuid not null,
 list_id uuid not null,
 person_id uuid not null,
 watched_at timestamptz not null default now(),
 primary key (list_id,person_id),
 foreign key (list_id,company_id) references plan_board.lists(id,company_id) on delete cascade
);
alter table plan_board.list_watchers enable row level security;
alter table plan_board.list_watchers force row level security;
create policy own_company on plan_board.list_watchers using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);

-- Every act of the list menu is an entry of the board's activity.
alter table plan_board.activity drop constraint activity_kind_check;
alter table plan_board.activity add constraint activity_kind_check check (kind in (
 'board.created','list.created','list.renamed','list.moved','list.archived','list.restored','card.created','card.moved',
 'list.copied','list.sorted','list.colourChanged','list.collapsed','list.expanded','list.pinned','list.unpinned',
 'list.watched','list.unwatched','list.limitChanged','card.archived','card.renamed'));
