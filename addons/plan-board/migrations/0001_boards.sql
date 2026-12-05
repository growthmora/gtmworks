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

-- Deleting a Company's Plan board data (#1367): gtmworks asks it, as postgres, from public.delete_addon_data once an
-- Administrator confirmed it with the Company's name; it answers how many boards went.
create or replace function plan_board.erase_company(c uuid) returns integer language plpgsql security definer set search_path='' as $$
declare gone integer;
begin
 delete from plan_board.boards where company_id=c;
 get diagnostics gone = row_count;
 return gone;
end $$;
revoke all on function plan_board.erase_company(uuid) from public;
grant execute on function plan_board.erase_company(uuid) to postgres;
