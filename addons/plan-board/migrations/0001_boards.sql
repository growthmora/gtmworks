-- The Plan board's first table (#1367, ADR 0045 item 2): a Company's boards, each with its name, who made it and when.
-- The add-on runs this as its own role, which owns what it makes in its schema; gtmworks made the role and the schema
-- (supabase/migrations/20270611000000_addons.sql). The board's lists and cards come with spec #1365's board core.
create table if not exists plan_board.boards (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 name text not null check (length(btrim(name)) between 1 and 200),
 made_by uuid not null,
 made_at timestamptz not null default now()
);
create index if not exists boards_company on plan_board.boards(company_id, made_at);

