-- #3421 (spec #3414, ADR 0068): an Agent works a Plan board as a board member, as itself. A board member is a person or
-- an Agent (plan_board.members.person_id names either: an Agent's row names its id in gtmworks, public.hermes_agents, read
-- through plan_board.agents, and its role is Member or Observer, never Admin, which the store holds). Who did a change,
-- wrote a comment or is on a card is named the same way: a person, or an Agent acting as itself.

-- A comment an Agent wrote as a member of the board names it as its author and in no mention (mention_id null); one it
-- wrote for the Member who mentioned it on a board it is not on keeps its mention, as before (0021_agent_comments.sql).
alter table plan_board.comments drop constraint comments_agent_in_a_mention;
alter table plan_board.comments add constraint comments_agent_in_a_mention check (mention_id is null or agent_id is not null);

-- An act done in the Run that a rule's "mention an Agent" started (ADR 0068 item 5): it sets no rule's "mention an Agent"
-- going, that rule's or another's, while the rules' other actions still run (store/rule-runs.mjs).
alter table plan_board.activity add column in_rule_run boolean not null default false;

-- What an Agent's make-card or attach answered, by the key it named (spec #3414 story 8): a repeat within a day answers
-- the first result, so a retry after a timeout makes no second card or file.
create table plan_board.agent_requests (
 company_id uuid not null references public.companies(id) on delete cascade,
 agent_id uuid not null,
 key text not null check (key ~ '^[A-Za-z0-9_.:-]{8,128}$'),
 kind text not null check (kind in ('card','attachment')),
 answer jsonb not null,
 made_at timestamptz not null default now(),
 primary key (company_id,agent_id,key)
);
create index agent_requests_made on plan_board.agent_requests(made_at);

do $$ begin
 execute 'alter table plan_board.agent_requests enable row level security';
 execute 'alter table plan_board.agent_requests force row level security';
 execute $p$create policy own_company on plan_board.agent_requests using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
  with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)$p$;
end $$;

comment on table plan_board.agent_requests is 'What a member Agent''s make-card or attach answered, by the idempotency key it named (#3421): a repeat within a day answers the first result. About who did what on the people''s board (ADR 0068).';
