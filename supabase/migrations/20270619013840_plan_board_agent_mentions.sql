-- #1384 (spec #1365, ADR 0045 item 4, ADR 0033 item 5): a Member mentions an Agent in a Plan card's comment. Who may be
-- mentioned, who asked which Agent where, and the Run that answers, are about people: who asked, for whom an Agent acts,
-- who wrote (ADR 0039 home 3). What the Agent does in its Run is the Engine's, and nothing of it is kept here: its session
-- holds it, and the comment it writes is the Plan board's (addons/plan-board/migrations/0020_agent_comments.sql).

-- The Company's Agents as a Plan card names its author (#1384): each with its name and its face's colour, so a comment an
-- Agent wrote shows under its name and face, as gtmworks has them now. Only the Company the Add-on's transaction names is
-- seen, as plan_board.people (20270614000000_plan_board_people.sql).
create view plan_board.agents with (security_barrier) as
 select a.company_id, a.id as agent_id, a.name, coalesce(l.colour,'slate') as colour
 from public.hermes_agents a left join public.agent_looks l on l.agent_id=a.id and l.company_id=a.company_id
 where a.company_id=nullif(current_setting('plan_board.company',true),'')::uuid;
revoke all on plan_board.agents from public;
grant select on plan_board.agents to plan_board;

-- The Agents each active Member of the Company may mention: the Agents picked for them (ADR 0033 item 5), as
-- public.agent_visible_to reads it (the main Agent for everyone, every Agent for an Administrator, any other Agent for
-- whom it was picked). A Guest is no Member and is offered no Agent. Written out rather than calling agent_visible_to,
-- which the Add-on's role may not execute; supabase/tests/plan_board_agent_mentions.sql holds the two equal.
create view plan_board.agent_picks with (security_barrier) as
 select m.company_id, m.person_id, a.id as agent_id
 from public.members m join public.hermes_agents a on a.company_id=m.company_id
 where m.removed_at is null and m.company_id=nullif(current_setting('plan_board.company',true),'')::uuid
  and (a.is_default or m.role='owner'
   or exists(select 1 from public.member_agent_access x where x.company_id=m.company_id and x.person_id=m.person_id and x.agent_id=a.id));
revoke all on plan_board.agent_picks from public;
grant select on plan_board.agent_picks to plan_board;

-- One Agent mentioned in one comment (#1384): the Add-on writes it with the comment, in the comment's transaction, and
-- gtmworks's worker starts the Agent's Run for it through its one way to the Engine (lib/plan-board-mentions.mjs), then
-- closes it when the Run ends. The Run's session is chosen by gtmworks, so the comment opens it; `grant_hash` is the hash
-- of the grant the Run's three tools carry (lib/engine/gtmworks-plugin/plan.py), good for that board and that card while
-- the Run lasts and for nothing once it has ended. `input` is what the Agent is asked, written before the Run is first
-- sent, so a start tried again sends the very words it sent with the same idempotency key; `profile` is the Agent's profile then,
-- where its Run is started and read until it ends, wherever the Agent is moved meanwhile. `outcome`: the Run `completed`, `failed` (it ended in error, was
-- stopped, or the Engine lost it), or was `refused` (the Member left the Company, the Agent is no longer picked for them,
-- or its comment, card or board was deleted: `withdrawn_at`, which the Add-on writes in the deleting transaction). The
-- worker closes a refused mention and takes back its grant; a Run already started goes on as the Agent's (ADR 0020).
create table public.plan_board_mentions (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 board_id uuid not null,
 card_id uuid not null,
 comment_id uuid not null,
 agent_id uuid not null references public.hermes_agents(id) on delete cascade,
 person_id uuid not null references public.people(id) on delete cascade,
 asked_at timestamptz not null default now(),
 session text check (session ~ '^[A-Za-z0-9_.:-]{1,200}$'),
 run text check (run ~ '^[\w.:-]{1,200}$'),
 grant_hash text unique check (grant_hash ~ '^[0-9a-f]{64}$'),
 input text check (length(input) between 1 and 4000),
 profile text check (profile ~ '^[a-zA-Z0-9_-]{1,100}$'),
 started_at timestamptz,
 withdrawn_at timestamptz,
 ended_at timestamptz,
 outcome text check (outcome in ('completed','failed','refused')),
 unique (comment_id, agent_id),
 constraint plan_board_mentions_ended check ((ended_at is null)=(outcome is null))
);
create index plan_board_mentions_open on public.plan_board_mentions(asked_at) where ended_at is null;
create index plan_board_mentions_card on public.plan_board_mentions(card_id, asked_at);
alter table public.plan_board_mentions enable row level security;
alter table public.plan_board_mentions force row level security;
revoke all on public.plan_board_mentions from public, anon, authenticated, service_role, plan_board;
-- The worker reads what waits and writes the Run's start and end; the Add-on writes a mention with its comment, reads a
-- card's mentions for its history and its tools, withdraws those of a comment, card or board it deletes, and deletes them
-- with the Company's data (erase).
grant select, update on public.plan_board_mentions to service_role;
grant select, insert, delete on public.plan_board_mentions to plan_board;
grant update (withdrawn_at) on public.plan_board_mentions to plan_board;
create policy plan_board_mentions_plan_board on public.plan_board_mentions for all to plan_board
 using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);

-- The worker's open mentions: each not ended yet, 200 at a time after the last one read (`after`), so a pass reads them
-- all and mentions an unanswering Engine holds never keep the rest from their turn; each with the Agent's own profile and whether its Run may still
-- go on for the Member who asked: they are an active Member (no Guest, whose mention starts nothing) and the Agent is
-- still picked for them (ADR 0033 item 5), the Plan board is still on for the Company, and its comment, card and board
-- were not deleted.
create function public.plan_board_mention_work(after uuid default null) returns table(id uuid, company_id uuid, agent_id uuid, person_id uuid, board_id uuid,
 card_id uuid, comment_id uuid, session text, run text, input text, started_at timestamptz, asked_at timestamptz, profile text, allowed boolean)
language sql stable security definer set search_path='' as $$
 select n.id, n.company_id, n.agent_id, n.person_id, n.board_id, n.card_id, n.comment_id, n.session, n.run, n.input, n.started_at, n.asked_at, coalesce(n.profile, a.profile),
  n.withdrawn_at is null
   and exists(select 1 from public.members m where m.company_id=n.company_id and m.person_id=n.person_id and m.removed_at is null)
   and public.agent_visible_to(n.company_id, n.person_id, n.agent_id)
   and exists(select 1 from public.company_addons o join public.install_addons i on i.addon=o.addon and i.version is not null
    where o.company_id=n.company_id and o.addon='plan-board' and o.turned_on)
 from public.plan_board_mentions n join public.hermes_agents a on a.id=n.agent_id
 where n.ended_at is null and (after is null or n.id>after) order by n.id limit 200;
$$;
revoke all on function public.plan_board_mention_work(uuid) from public, anon, authenticated, plan_board;
grant execute on function public.plan_board_mention_work(uuid) to service_role;

-- What a Run's grant reaches (lib/plan-board-agent.mjs): the mention the grant was made for, from when the worker handed
-- it to the Engine until the Run ended (the Engine may call a tool before the worker has written that the Run started; a
-- start tried again keeps a new grant, so one never started reaches nothing), and
-- the Member it acts for as the gate passes a person to the Add-on (their Role, language and theme, and the turn-on of the
-- Plan board), only while they are an active Member, the Agent is still picked for them, the Plan board is on and its
-- comment, card and board were not deleted. Any
-- other grant, one whose Run has ended among them, answers nothing.
create function public.plan_board_mention_granted(asked text) returns table(mention uuid, company_id uuid, slug text, board_id uuid,
 card_id uuid, agent_id uuid, person_id uuid, role text, language text, theme text, turned_on timestamptz)
language sql stable security definer set search_path='' as $$
 select n.id, n.company_id, c.slug, n.board_id, n.card_id, n.agent_id, n.person_id, m.role::text, p.language, p.theme, o.changed_at
 from public.plan_board_mentions n
 join public.companies c on c.id=n.company_id
 join public.members m on m.company_id=n.company_id and m.person_id=n.person_id and m.removed_at is null
 join public.people p on p.id=n.person_id
 join public.company_addons o on o.company_id=n.company_id and o.addon='plan-board' and o.turned_on
 join public.install_addons i on i.addon=o.addon and i.version is not null
 where asked ~ '^[A-Za-z0-9_-]{43}$' and n.grant_hash=encode(pg_catalog.sha256(convert_to(asked,'UTF8')),'hex')
  and n.ended_at is null and n.withdrawn_at is null and public.agent_visible_to(n.company_id, n.person_id, n.agent_id);
$$;
revoke all on function public.plan_board_mention_granted(text) from public, anon, authenticated, plan_board;
grant execute on function public.plan_board_mention_granted(text) to service_role;

-- The Run behind a comment (#1384), for the page that opens it: the Agent, its session and how it went, for an active
-- Member of the Company to whom the Agent is shown. Anyone else is answered nothing. Only the page asks, with the person
-- it has signed in, and it then asks the Add-on whether they read the mention's board and its card's: a board's rules are
-- the Add-on's, so the person's own client may not read a mention past them.
create function public.plan_board_mention_read(c uuid, asked uuid, person uuid) returns table(agent_id uuid, session text, run text, asked_at timestamptz,
 started_at timestamptz, ended_at timestamptz, outcome text, board_id uuid, card_id uuid, comment_id uuid, person_id uuid, profile text)
language sql stable security definer set search_path='' as $$
 select n.agent_id, n.session, n.run, n.asked_at, n.started_at, n.ended_at, n.outcome, n.board_id, n.card_id, n.comment_id, n.person_id,
  coalesce(n.profile, (select a.profile from public.hermes_agents a where a.id=n.agent_id))
 from public.plan_board_mentions n
 where n.company_id=c and n.id=asked and person is not null
  and exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null)
  and public.agent_visible_to(c, person, n.agent_id);
$$;
revoke all on function public.plan_board_mention_read(uuid,uuid,uuid) from public, anon, authenticated, plan_board;
grant execute on function public.plan_board_mention_read(uuid,uuid,uuid) to service_role;

