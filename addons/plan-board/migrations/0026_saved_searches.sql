-- Saved searches (#1865, spec #1365): the search page's searches a person saved, theirs alone. A saved search is the
-- page's query as its form writes it, the words and the page's filters in the form's order (../public/saved-searches.mjs),
-- named by its words; at most 50 a person (store/saved-searches.mjs). About people: a person's own saved searches
-- (ADR 0045). Every row carries its Company and the same forced policy as 0002_lists_cards_activity.sql; a person is
-- named by their id in gtmworks (plan_board.people).
create table plan_board.saved_searches (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 person_id uuid not null,
 query text not null check (char_length(query) between 1 and 4000),
 words text not null check (words=btrim(words) and char_length(words) between 1 and 500),
 made_at timestamptz not null default now(),
 unique (company_id,person_id,query)
);
comment on table plan_board.saved_searches is 'The searches each person saved on the search page, their words and the page''s filters, theirs alone (#1865): a person''s own saved searches, about people (ADR 0045).';
alter table plan_board.saved_searches enable row level security;
alter table plan_board.saved_searches force row level security;
create policy own_company on plan_board.saved_searches using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);
