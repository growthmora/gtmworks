-- A board's Dashboard (#1388, spec #1365 story 72). Every row carries its Company and the forced policy of
-- 0002_lists_cards_activity.sql; a person is named by their id in gtmworks (plan_board.people).

-- A board's tiles, in their order, once someone on the board changed them: each `{id, data, chart}`, `data` one of list,
-- due, member and label, `chart` bar or pie (public/tiles.mjs). A board with no row shows the four it starts with.
create table plan_board.dashboards (
 company_id uuid not null,
 board_id uuid primary key,
 tiles jsonb not null check (jsonb_typeof(tiles)='array' and jsonb_array_length(tiles)<=12),
 changed_by uuid not null,
 changed_at timestamptz not null default now(),
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
alter table plan_board.dashboards enable row level security;
alter table plan_board.dashboards force row level security;
create policy own_company on plan_board.dashboards using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);

comment on table plan_board.dashboards is 'A Plan board''s Dashboard tiles, in the order its people put them, each counting the board''s cards by list, due date, member or label as a bar or pie chart (#1388).';

-- The Timeline and the Dashboard among the views a person leaves a board in (0021_views.sql, store/views.mjs).
alter table plan_board.board_views drop constraint board_views_view_check,
 add constraint board_views_view_check check (view in ('board','table','calendar','timeline','dashboard'));
