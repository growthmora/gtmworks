-- Company views (#1389, spec #1365 story 74): a table or a calendar of the Plan cards across the boards a person picks,
-- theirs alone. Each person's choice is kept, the boards they picked and the view, so the page opens on it again on any
-- device; what it shows is read from the boards each time, and a board they no longer read shows nothing. About people:
-- how a person looks at their Company's work (ADR 0045). Every row carries its Company and the same forced policy as
-- 0002_lists_cards_activity.sql; a person is named by their id in gtmworks (plan_board.people).
create table plan_board.company_views (
 company_id uuid not null,
 person_id uuid not null,
 boards uuid[] not null default '{}' check (cardinality(boards)<=100),
 view text not null default 'table' check (view in ('table','calendar')),
 changed_at timestamptz not null default now(),
 primary key (company_id,person_id)
);
comment on table plan_board.company_views is 'The boards each person picked for their Company views and whether they see them as a table or a calendar, theirs alone (#1389): how a person looks at their Company''s work, about people (ADR 0045).';
alter table plan_board.company_views enable row level security;
alter table plan_board.company_views force row level security;
create policy own_company on plan_board.company_views using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);
