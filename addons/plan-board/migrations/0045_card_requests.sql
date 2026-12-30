-- A new Plan card's request key (#5053): the key the window that makes a Plan card of a whiteboard's node sends with each
-- attempt at it, and the card that attempt made, once. A press repeated, or one whose answer was lost and is sent again,
-- makes one card and is answered with it. The key is the person's own (their Company, themselves and the key). Rows older
-- than a day are deleted by the Add-on's own sweep (store/request-keys.mjs), as copy_requests's are. Every row carries its
-- Company and a forced policy as 0027_copy_requests.sql's.
create table plan_board.card_requests (
 company_id uuid not null,
 person_id uuid not null,
 request_key uuid not null,
 card_id uuid,
 made_at timestamptz not null default now(),
 primary key (company_id,person_id,request_key)
);
create index card_requests_made on plan_board.card_requests(made_at);
comment on table plan_board.card_requests is 'The Plan card a person''s request key made, once, so a card whose answer was lost and is asked for again, or two sends of one key at once, make one card and answer with it (#5053): who made what on a board, about people (ADR 0033).';
alter table plan_board.card_requests enable row level security;
alter table plan_board.card_requests force row level security;
create policy own_company on plan_board.card_requests using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);
