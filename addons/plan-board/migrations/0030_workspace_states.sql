-- The boards home's and the workspace's states that had no code behind them (#2458, spec #2350), each about people
-- (ADR 0045): a board template's category and a person's dismissal of Home's templates, the Due and Show completed
-- filters of a person's Company views, and the Company's workspace exports with who made each and when. Every new row
-- carries its Company and the same forced policy as 0002_lists_cards_activity.sql.

-- A template's category, picked by its Admins from the reference's list; the gallery filters by it.
alter table plan_board.boards add column template_category text
 check (template_category in ('business','design','education','engineering','marketing','projects','remote'));

-- Home's Most popular templates put away by the person, theirs alone, until they show it again from the gallery.
alter table plan_board.person_settings add column templates_dismissed boolean not null default false;

-- A person's Company views show the cards due within a stretch, or none with dates, and the completed ones or not.
alter table plan_board.company_views
 add column due text not null default 'any' check (due in ('any','overdue','week','none')),
 add column completed boolean not null default true;

-- An export of every board of the Company an Administrator reads, as CSV or JSON: who made it, when, and how many
-- boards it held. The file itself is written when it is asked for and is not kept.
create table plan_board.workspace_exports (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null,
 person_id uuid not null,
 format text not null check (format in ('csv','json')),
 boards integer not null check (boards>=0),
 made_at timestamptz not null default now()
);
comment on table plan_board.workspace_exports is 'The exports of every board of a Company an Administrator read, as CSV or JSON, with who made each and when (#2458): who took the Company''s boards out, about people (ADR 0045).';
create index workspace_exports_company on plan_board.workspace_exports(company_id,made_at desc);
alter table plan_board.workspace_exports enable row level security;
alter table plan_board.workspace_exports force row level security;
create policy own_company on plan_board.workspace_exports using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);
