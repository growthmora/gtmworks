-- A person's Home (#1395, spec #1365): the Plan boards each person opened lately, theirs alone, so their Home shows the
-- boards they recently viewed, the latest first. About people: who looked at which board and when (ADR 0045, vault
-- decision 0121). Every row carries its Company and the same forced policy as 0002_lists_cards_activity.sql; a person is
-- named by their id in gtmworks (plan_board.people). One row a board and person, moved on each time they open it; a
-- board deleted takes its rows with it.
create table plan_board.board_views (
 company_id uuid not null,
 board_id uuid not null,
 person_id uuid not null,
 viewed_at timestamptz not null default now(),
 primary key (board_id,person_id),
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
comment on table plan_board.board_views is 'The Plan boards each person opened lately, theirs alone, so their Home shows the boards they recently viewed, the latest first (#1395): who looked at which board and when, about people (ADR 0045).';
create index board_views_person on plan_board.board_views(company_id,person_id,viewed_at desc);
alter table plan_board.board_views enable row level security;
alter table plan_board.board_views force row level security;
create policy own_company on plan_board.board_views using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);

