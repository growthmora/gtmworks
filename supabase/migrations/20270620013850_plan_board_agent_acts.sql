-- #1385 (spec #1365, ADR 0045 item 5): the AI acts on a Plan card (summarise it, suggest a checklist, make a cover image,
-- make a card from an image) are done by the Company's main Agent and offered to the person as suggestions. Who asked
-- which act where, and the Run that answers it, are about people: who asked, for whom the Agent acts (ADR 0039 home 3),
-- as a mention's are (20270619013840_plan_board_agent_mentions.sql). What the Agent does in its Run is the Engine's, and
-- nothing of it is kept here: its session holds it, and what it suggests is offered on the Plan board until the person
-- adds it or not (addons/plan-board/migrations/0023_agent_acts.sql).

-- One act a person asked of the main Agent on a Plan card, or in a list for a card made from an image (#1385): the
-- Add-on writes it, and gtmworks's worker starts the main Agent's Run for it through its one way to the Engine
-- (lib/plan-board-acts.mjs), then closes it when the Run ends. As a mention's: the session is chosen by gtmworks,
-- `grant_hash` is the hash of the grant the Run's tools carry (good for that board and that card or list while the Run
-- lasts), `input` the words the Agent is asked, written before the Run is first sent, and `profile` the main Agent's
-- profile then, with `agent_id` the main Agent itself. `outcome`: the Run `completed`, `failed`, was `refused` (the
-- person left the Company, the Plan board was turned off (even if turned on again since the act was asked), or its card, list or board was deleted: `withdrawn_at`, which
-- the Add-on writes in the deleting transaction), or found `noModel`: the Company's Engine has no model sign-in, so the
-- act says what is missing and where an Administrator adds it.
create table public.plan_board_acts (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 board_id uuid not null,
 card_id uuid,
 list_id uuid,
 act text not null check (act in ('summary','checklist','cover','card')),
 person_id uuid not null references public.people(id) on delete cascade,
 agent_id uuid references public.hermes_agents(id) on delete set null,
 asked_at timestamptz not null default now(),
 session text check (session ~ '^[A-Za-z0-9_.:-]{1,200}$'),
 run text check (run ~ '^[\w.:-]{1,200}$'),
 grant_hash text unique check (grant_hash ~ '^[0-9a-f]{64}$'),
 -- What the person asked for, in their words, when the act takes them: a checklist's or a cover's prompt.
 prompt text check (length(prompt) between 1 and 1000),
 input text check (length(input) between 1 and 6000),
 profile text check (profile ~ '^[a-zA-Z0-9_-]{1,100}$'),
 started_at timestamptz,
 withdrawn_at timestamptz,
 ended_at timestamptz,
 outcome text check (outcome in ('completed','failed','refused','noModel')),
 constraint plan_board_acts_ended check ((ended_at is null)=(outcome is null)),
 -- A card made from an image is asked in a list; every other act on a card.
 constraint plan_board_acts_where check (case when act='card' then card_id is null and list_id is not null else card_id is not null and list_id is null end)
);
create index plan_board_acts_open on public.plan_board_acts(asked_at) where ended_at is null;
create index plan_board_acts_card on public.plan_board_acts(card_id, asked_at) where card_id is not null;
create index plan_board_acts_person on public.plan_board_acts(person_id, asked_at);
alter table public.plan_board_acts enable row level security;
alter table public.plan_board_acts force row level security;
revoke all on public.plan_board_acts from public, anon, authenticated, service_role, plan_board;
-- The worker reads what waits and writes the Run's start and end; the Add-on writes an act a person asks, reads how it
-- stands for the person's page and the Agent's tools, withdraws those of a card, list or board it deletes, and deletes
-- them with the Company's data (erase).
grant select, update on public.plan_board_acts to service_role;
grant select, insert, delete on public.plan_board_acts to plan_board;
grant update (withdrawn_at) on public.plan_board_acts to plan_board;
create policy plan_board_acts_plan_board on public.plan_board_acts for all to plan_board
 using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);

-- The worker's open acts: each not ended yet, 200 at a time after the last one read (`after`), each with the main
-- Agent of its Company (the one it started with, once started) and its profile, and whether its Run may still go on for
-- the person who asked: they are an active Member (no Guest), the Company has a main Agent, the Plan board is still on,
-- and its card, list and board were not deleted.
create function public.plan_board_act_work(after uuid default null) returns table(id uuid, company_id uuid, act text, agent_id uuid, person_id uuid,
 board_id uuid, card_id uuid, list_id uuid, prompt text, session text, run text, input text, started_at timestamptz, asked_at timestamptz, profile text, allowed boolean)
language sql stable security definer set search_path='' as $$
 select n.id, n.company_id, n.act, coalesce(n.agent_id, a.id), n.person_id, n.board_id, n.card_id, n.list_id, n.prompt, n.session, n.run, n.input, n.started_at,
  n.asked_at, coalesce(n.profile, a.profile),
  n.withdrawn_at is null and a.id is not null
   and exists(select 1 from public.members m where m.company_id=n.company_id and m.person_id=n.person_id and m.removed_at is null)
   and exists(select 1 from public.company_addons o join public.install_addons i on i.addon=o.addon and i.version is not null
    where o.company_id=n.company_id and o.addon='plan-board' and o.turned_on and (o.changed_at is null or n.asked_at>=o.changed_at))
 from public.plan_board_acts n left join public.hermes_agents a on a.company_id=n.company_id and a.is_default
 where n.ended_at is null and (after is null or n.id>after) order by n.id limit 200;
$$;
revoke all on function public.plan_board_act_work(uuid) from public, anon, authenticated, plan_board;
grant execute on function public.plan_board_act_work(uuid) to service_role;

-- What an act's grant reaches (lib/plan-board-agent.mjs): the act the grant was made for, from when the worker handed it
-- to the Engine until the Run ended, and the person it acts for as the gate passes a person to the Add-on, only while
-- they are an active Member, the Plan board is on and its card, list and board were not deleted. Any other grant
-- answers nothing.
create function public.plan_board_act_granted(asked text) returns table(act uuid, kind text, company_id uuid, slug text, board_id uuid,
 agent_id uuid, person_id uuid, role text, language text, theme text, turned_on timestamptz)
language sql stable security definer set search_path='' as $$
 select n.id, n.act, n.company_id, c.slug, n.board_id, n.agent_id, n.person_id, m.role::text, p.language, p.theme, o.changed_at
 from public.plan_board_acts n
 join public.companies c on c.id=n.company_id
 join public.members m on m.company_id=n.company_id and m.person_id=n.person_id and m.removed_at is null
 join public.people p on p.id=n.person_id
 join public.company_addons o on o.company_id=n.company_id and o.addon='plan-board' and o.turned_on
  and (o.changed_at is null or n.asked_at>=o.changed_at)
 join public.install_addons i on i.addon=o.addon and i.version is not null
 where asked ~ '^[A-Za-z0-9_-]{43}$' and n.grant_hash=encode(pg_catalog.sha256(convert_to(asked,'UTF8')),'hex')
  and n.ended_at is null and n.withdrawn_at is null and n.agent_id is not null;
$$;
revoke all on function public.plan_board_act_granted(text) from public, anon, authenticated, plan_board;
grant execute on function public.plan_board_act_granted(text) to service_role;
