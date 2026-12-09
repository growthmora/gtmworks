-- A message the Plan board received, at the address it was sent to, with the Plan card or comment it wrote (#1840): its
-- key is its Message-ID (angle brackets and spaces trimmed), or else the SHA-256 of its bytes as they came; its address
-- is a board address's token, or a card address's card and person, so the same message to two addresses is two messages.
-- The key is taken in the transaction that writes the card or comment, so a handover the mail service tries again writes
-- nothing and answers the first answer; a card or comment deleted takes its key with it. About people: what a person sent
-- in (ADR 0045, vault decision 0121). Every row carries its Company and the same forced policy as 0002_lists_cards_activity.sql.
create table plan_board.emailed_in (
 company_id uuid not null references public.companies(id) on delete cascade,
 address text not null check (address<>''),
 key text not null check (char_length(key) between 1 and 998),
 -- The card, and the comment when the address was a card's: taken before either is made, so both are named by this row's
 -- update in the same transaction.
 card_id uuid references plan_board.cards(id) on delete cascade,
 comment_id uuid references plan_board.comments(id) on delete cascade,
 made_at timestamptz not null default now(),
 primary key (company_id,address,key),
 check (comment_id is null or card_id is not null)
);
create index emailed_in_card on plan_board.emailed_in(card_id);
create index emailed_in_comment on plan_board.emailed_in(comment_id);
comment on table plan_board.emailed_in is 'The key of a message the Plan board received at one address, with the card or comment it wrote, so a handover the mail service tries again writes once (#1840): what a person sent in, about people (ADR 0045).';
alter table plan_board.emailed_in enable row level security;
alter table plan_board.emailed_in force row level security;
create policy own_company on plan_board.emailed_in using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);
