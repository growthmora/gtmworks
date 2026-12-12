-- Recent cards (#2451, spec #2350): the Plan cards each person opened lately, theirs alone, so the search box offers
-- them before anything is typed, the latest first, beside the boards they recently viewed (0019_home.sql). About people:
-- who looked at which card and when (ADR 0045). Every row carries its Company and the same forced policy as
-- 0002_lists_cards_activity.sql; a person is named by their id in gtmworks (plan_board.people). One row a card and person,
-- moved on each time they open it; a card deleted, or its board, takes its rows with it. A row names the card alone, not its
-- board, so a card moved to another board keeps it. Only what the person may still read
-- is ever offered (store/recent-cards.mjs).
create table plan_board.card_views (
 company_id uuid not null,
 card_id uuid not null,
 person_id uuid not null,
 viewed_at timestamptz not null default now(),
 primary key (card_id,person_id),
 foreign key (card_id,company_id) references plan_board.cards(id,company_id) on delete cascade
);
comment on table plan_board.card_views is 'The Plan cards each person opened lately, theirs alone, so the search box offers their recent cards, the latest first (#2451): who looked at which card and when, about people (ADR 0045).';
create index card_views_person on plan_board.card_views(company_id,person_id,viewed_at desc);
alter table plan_board.card_views enable row level security;
alter table plan_board.card_views force row level security;
create policy own_company on plan_board.card_views using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);
