-- #3845: when a person last changed their choice of a report email (store/report-emails.mjs). A choice is first sent
-- once it has stood unchanged a few seconds, so a person who picks Daily and then All board members is not sent the
-- report to them alone in between, with the members left to wait a day.
alter table plan_board.report_emails add column chosen_at timestamptz not null default now();
