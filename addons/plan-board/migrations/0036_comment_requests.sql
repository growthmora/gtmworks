-- A comment's request key (#3522): the key a page makes for one comment a person means to write, sent with each attempt
-- at it, and the comment that attempt wrote, once. A comment whose answer was lost and is sent again, from the same tab,
-- after a reconnect or while the first is still under way, writes one comment, one history entry and one of each thing it
-- set going, and every attempt is answered with that comment. The key is the person's own (their Company, themselves and
-- the key), so another person's key with the same value is another comment, and it names the card and the text it was
-- made for: the same key sent with another card or other words is refused. The words are kept as their SHA-256 alone, so
-- no second copy of what a person wrote is kept here. Rows older than a day are deleted by the Add-on's own sweep
-- (store/card-actions.mjs), as copy_requests's are. Every row carries its Company and a forced policy as 0027_copy_requests.sql's.
create table plan_board.comment_requests (
 company_id uuid not null,
 person_id uuid not null,
 request_key uuid not null,
 card_id uuid not null,
 body_digest text not null check (body_digest ~ '^[0-9a-f]{64}$'),
 comment_id uuid,
 made_at timestamptz not null default now(),
 primary key (company_id,person_id,request_key)
);
create index comment_requests_made on plan_board.comment_requests(made_at);
comment on table plan_board.comment_requests is 'The comment a person''s comment request key wrote, once, so a comment whose answer was lost and is sent again, or two sends of one key at once, write one comment and answer with it (#3522): who wrote what on a board, about people (ADR 0033).';
alter table plan_board.comment_requests enable row level security;
alter table plan_board.comment_requests force row level security;
create policy own_company on plan_board.comment_requests using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);
