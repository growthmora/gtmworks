-- A copy's request key (#1814): the key a page sends with a copy, and the cards it made, once. A copy whose answer was
-- lost and is sent again from the same form, or two sends of one key at once, make one copy, and the second answer names
-- the same cards. About people: a person's own copies (ADR 0045). Every row carries its Company and the forced policy of
-- 0002_lists_cards_activity.sql; a person is named by their id in gtmworks (plan_board.people). Rows older than a day are
-- deleted by the Add-on's own sweep (store/card-actions.mjs).
create table plan_board.copy_requests (
 company_id uuid not null,
 person_id uuid not null,
 request_key uuid not null,
 cards uuid[] not null default '{}',
 made_at timestamptz not null default now(),
 primary key (company_id,person_id,request_key)
);
create index copy_requests_made on plan_board.copy_requests(made_at);
comment on table plan_board.copy_requests is 'The Plan cards a person''s copy request key made, once, so a copy whose answer was lost and is sent again, or two sends at once, make one copy and answer with the same cards (#1814): a person''s own copies, about people (ADR 0045).';
alter table plan_board.copy_requests enable row level security;
alter table plan_board.copy_requests force row level security;
create policy own_company on plan_board.copy_requests using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);
