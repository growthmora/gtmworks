-- A person's Drawer, their Planner and the split screen (#1394, spec #1365 stories 83 to 85). Every row carries its
-- Company and the forced policy of 0002_lists_cards_activity.sql; a person is named by their id in gtmworks
-- (plan_board.people).

-- The Drawer (GLOSSARY.md: Drawer / الدرج), a person's own private place for Plan cards that have no board yet: a board
-- of one list that names its owner, made the first time they open it (store/drawer.mjs). Its owner alone reads and
-- changes it, a Company Administrator included (store/access.mjs); it is never listed among the Company's boards. Its
-- Plan cards are Plan cards like any other, and a move takes one to a board and a list.
alter table plan_board.boards add column drawer_of uuid;
alter table plan_board.boards add constraint boards_drawer_private check (drawer_of is null or visibility='private');
create unique index boards_drawer on plan_board.boards(company_id,drawer_of) where drawer_of is not null;

-- Focus time on a person's Planner: a block of their own time, from and to, for one Plan card, one checklist item or
-- under a title of its own. Their own alone: nobody else reads it, and it is in no board's activity. A block for an item
-- names the item alone, its card read through it (store/planner.mjs). A card or an item deleted leaves its block,
-- untitled, for its owner to delete.
create table plan_board.focus_blocks (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 person_id uuid not null,
 card_id uuid references plan_board.cards(id) on delete set null,
 item_id uuid references plan_board.checklist_items(id) on delete set null,
 title text check (title=btrim(title) and char_length(title) between 1 and 200),
 starts_at timestamptz not null,
 ends_at timestamptz not null,
 created_at timestamptz not null default now(),
 check (card_id is null or item_id is null),
 check (ends_at>starts_at and ends_at-starts_at<=interval '24 hours')
);
create index focus_blocks_person on plan_board.focus_blocks(company_id,person_id,starts_at);
alter table plan_board.focus_blocks enable row level security;
alter table plan_board.focus_blocks force row level security;
create policy own_company on plan_board.focus_blocks using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);

-- The split screen a person last left (store/boards.mjs layout): which of its panels are open and how wide the Drawer and
-- the Planner are, theirs alone, kept with their other choices.
alter table plan_board.person_settings add column layout jsonb;
