-- Report abuse (#2450, spec #2350): what a person on a board reported from its menu, kept for the Company's
-- Administrators to read inside gtmworks and never mailed (decided by Omar, 2026-12-11). Each row keeps who sent it, from
-- which board (and card, when it was sent from one), when, the reason chosen and what they wrote; once an Administrator
-- marks it handled, who did and when. About people: who reported what on a board, and the Administrators who read it
-- (ADR 0045). Every row carries its Company and the same forced policy as 0002_lists_cards_activity.sql; a person is named
-- by their id in gtmworks (plan_board.people), so a person erased from gtmworks is no longer named on their reports. The
-- board and card are kept by their ids alone, so a report outlives a board deleted after it was sent.
create table plan_board.abuse_reports (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 board_id uuid not null,
 card_id uuid,
 person_id uuid not null,
 reason text not null check (reason in ('spam','harassment','inappropriate','private','other')),
 body text not null check (body=btrim(body) and char_length(body) between 1 and 2000),
 made_at timestamptz not null default now(),
 handled_at timestamptz,
 handled_by uuid,
 constraint abuse_reports_handled check ((handled_at is null)=(handled_by is null))
);
create index abuse_reports_company on plan_board.abuse_reports(company_id,(handled_at is null) desc,made_at desc,id desc);
comment on table plan_board.abuse_reports is 'What a person on a Plan board reported from its menu, who sent it, from which board or card and when, and which Administrator marked it handled, kept for the Company''s Administrators to read in gtmworks and never mailed (#2450): who reported what, about people (ADR 0045).';
alter table plan_board.abuse_reports enable row level security;
alter table plan_board.abuse_reports force row level security;
create policy own_company on plan_board.abuse_reports using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);
