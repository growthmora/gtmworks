-- #3704: a board's reports sent by email (design-reference-layout: Automation › Reports, Email and To), chosen by a
-- person of the board for themselves or for every member of the board, daily, weekly or monthly, its dates on the clock
-- of the zone they chose it in. A row is a person's
-- choice for one report of one board, about people (ADR 0045); its rows carry their Company and the same forced policy
-- as 0002_lists_cards_activity.sql.
create table plan_board.report_emails (
 company_id uuid not null,
 board_id uuid not null,
 person_id uuid not null,
 what text not null check (what in ('snapshot','dueSoon','mine','overdue')),
 every text not null check (every in ('day','week','month')),
 send_to text not null check (send_to in ('me','members')),
 zone text not null check (char_length(zone) between 1 and 64),
 sent_at timestamptz,
 made_at timestamptz not null default now(),
 primary key (board_id,person_id,what),
 foreign key (board_id,company_id) references plan_board.boards(id,company_id) on delete cascade
);
comment on table plan_board.report_emails is 'A person''s choice to be sent a board''s report by email, or to send it to every member of the board, daily, weekly or monthly, and when it was last sent (#3704): who is emailed what, about people (ADR 0045).';
create index report_emails_company on plan_board.report_emails(company_id);
alter table plan_board.report_emails enable row level security;
alter table plan_board.report_emails force row level security;
create policy own_company on plan_board.report_emails using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);
