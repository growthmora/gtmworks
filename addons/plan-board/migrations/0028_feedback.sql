-- Automation feedback (#2595, spec #2350): what a board's Admin wrote in the Automation panel's "Send feedback" dialog.
-- It is kept for the Company's Administrators to read in gtmworks, and is never mailed (decided for #2450). Each row
-- keeps who sent it, from which board, when, and what they wrote. About people: the feedback people send (ADR 0045). Every
-- row carries its Company and the same forced policy as 0002_lists_cards_activity.sql; a person is named by their id in
-- gtmworks (plan_board.people). The board is kept by its id alone, so the feedback outlives a board that was deleted.
create table plan_board.automation_feedback (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 board_id uuid not null,
 person_id uuid not null,
 body text not null check (body=btrim(body) and char_length(body) between 1 and 2000),
 made_at timestamptz not null default now()
);
create index automation_feedback_company on plan_board.automation_feedback(company_id,made_at desc,id desc);
comment on table plan_board.automation_feedback is 'The feedback a board''s Admin sent from the Automation panel, who sent it, from which board and when, kept for the Company''s Administrators to read in gtmworks and never mailed (#2595): the feedback people send, about people (ADR 0045).';
alter table plan_board.automation_feedback enable row level security;
alter table plan_board.automation_feedback force row level security;
create policy own_company on plan_board.automation_feedback using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);
