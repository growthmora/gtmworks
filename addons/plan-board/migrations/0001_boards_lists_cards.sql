-- The Plan board's first tables (#1368, spec #1365): boards, their lists, their Plan cards, and the activity, the record
-- of every change people make (who, when, what, before and after), which a board's activity, a card's history,
-- notifications and undo are read from. Made in gtmworks's database, in the schema gtmworks gives the Add-on
-- (supabase/migrations/20270611000000_plan_board_schema.sql), by the Add-on's own role; each is on supabase/register.json
-- under the Add-on. A person is named by their id in gtmworks (plan_board.people): no name or account is kept here.
--
-- Every row carries its Company (ADR 0004), and the Company is kept apart twice: each query names the Company the gate
-- said the person is in, and the database lets a transaction reach only the rows of the Company it set as
-- plan_board.company (store.mjs). The Add-on's role owns these tables, so the policies are forced on it too.
--
-- Order inside a board or a list is a number per item: a new list or card goes after the last (or, for a card, before
-- the first), and a move sends the position between its new neighbours.

create table plan_board.boards (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 name text not null check (name=btrim(name) and char_length(name) between 1 and 512),
 created_by uuid not null,
 created_at timestamptz not null default now(),
 unique (id,company_id)
);
create index boards_company on plan_board.boards(company_id,created_at);

create table plan_board.lists (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 board_id uuid not null,
 name text not null check (name=btrim(name) and char_length(name) between 1 and 512),
 position double precision not null check (position>0 and position<'infinity'),
 archived_at timestamptz,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 unique (id,board_id),
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
create index lists_board on plan_board.lists(board_id,position);

create table plan_board.cards (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 board_id uuid not null,
 list_id uuid not null,
 name text not null check (name=btrim(name) and char_length(name) between 1 and 16384),
 position double precision not null check (position>0 and position<'infinity'),
 archived_at timestamptz,
 created_by uuid not null,
 created_at timestamptz not null default now(),
 -- A Plan card is in exactly one list, of its own board.
 foreign key (list_id,board_id) references plan_board.lists(id,board_id) on delete cascade,
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
create index cards_list on plan_board.cards(list_id,position);

create table plan_board.activity (
 id bigint generated always as identity primary key,
 company_id uuid not null,
 board_id uuid not null,
 -- What the change was about, kept when that list or card later goes: the entry is history.
 list_id uuid,
 card_id uuid,
 person_id uuid not null,
 at timestamptz not null default now(),
 kind text not null check (kind in ('board.created','list.created','list.renamed','list.moved','list.archived','list.restored','card.created','card.moved')),
 before jsonb,
 after jsonb,
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
create index activity_board on plan_board.activity(board_id,id desc);
create index activity_card on plan_board.activity(card_id,id desc) where card_id is not null;

do $$ declare t text; begin
 foreach t in array array['boards','lists','cards','activity'] loop
  execute format('alter table plan_board.%I enable row level security',t);
  execute format('alter table plan_board.%I force row level security',t);
  execute format($p$create policy own_company on plan_board.%I using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
   with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)$p$,t);
 end loop;
end $$;
