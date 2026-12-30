-- #5563 (ADR 0103): a rule an Agent made on a Plan board it manages mentions another Agent of the board. The mention
-- names the Agent that asked and no person, and its Run acts as the mentioned Agent itself, for nobody. Every mention a
-- person made is as it was.

alter table public.plan_board_mentions alter column person_id drop not null;
alter table public.plan_board_mentions add column asked_by_agent uuid references public.hermes_agents(id) on delete cascade;
alter table public.plan_board_mentions add constraint plan_board_mentions_asked_by check ((person_id is null)<>(asked_by_agent is null));

-- The worker's open mentions, as before (20270623018970), and one an Agent asked: allowed while both are Agents of the
-- Company, which each row going with either Agent says, the Add-on having withdrawn those of an Agent taken off the board.
create or replace function public.plan_board_mention_work(after uuid default null) returns table(id uuid, company_id uuid, agent_id uuid, person_id uuid, board_id uuid,
 card_id uuid, comment_id uuid, session text, run text, input text, started_at timestamptz, asked_at timestamptz, profile text, allowed boolean)
language sql stable security definer set search_path='' as $$
 select n.id, n.company_id, n.agent_id, n.person_id, n.board_id, n.card_id, n.comment_id, n.session, n.run, n.input, n.started_at, n.asked_at, coalesce(n.profile, a.profile),
  n.withdrawn_at is null
   and (n.asked_by_agent is not null
    or exists(select 1 from public.members m where m.company_id=n.company_id and m.person_id=n.person_id and m.removed_at is null)
     and public.agent_visible_to(n.company_id, n.person_id, n.agent_id))
   and exists(select 1 from public.company_addons o join public.install_addons i on i.addon=o.addon and i.version is not null
    where o.company_id=n.company_id and o.addon='plan-board' and o.turned_on and (o.changed_at is null or n.asked_at>=o.changed_at))
 from public.plan_board_mentions n join public.hermes_agents a on a.id=n.agent_id
 where n.ended_at is null and (after is null or n.id>after) order by n.id limit 200;
$$;
revoke all on function public.plan_board_mention_work(uuid) from public, anon, authenticated, plan_board;
grant execute on function public.plan_board_mention_work(uuid) to service_role;

-- What a mention's grant reaches, as before, and one an Agent asked: the mentioned Agent as itself (its own id as the
-- person, role `agent`, addons/plan-board/contract.mjs agentRole), whose reach the Add-on reads from its member row.
create or replace function public.plan_board_mention_granted(asked text) returns table(mention uuid, company_id uuid, slug text, board_id uuid,
 card_id uuid, agent_id uuid, person_id uuid, role text, language text, theme text, turned_on timestamptz)
language sql stable security definer set search_path='' as $$
 select n.id, n.company_id, c.slug, n.board_id, n.card_id, n.agent_id, coalesce(n.person_id, n.agent_id), coalesce(m.role::text, 'agent'), p.language, p.theme, o.changed_at
 from public.plan_board_mentions n
 join public.companies c on c.id=n.company_id
 left join public.members m on m.company_id=n.company_id and m.person_id=n.person_id and m.removed_at is null
 left join public.people p on p.id=n.person_id
 join public.company_addons o on o.company_id=n.company_id and o.addon='plan-board' and o.turned_on
  and (o.changed_at is null or n.asked_at>=o.changed_at)
 join public.install_addons i on i.addon=o.addon and i.version is not null
 where asked ~ '^[A-Za-z0-9_-]{43}$' and n.grant_hash=encode(pg_catalog.sha256(convert_to(asked,'UTF8')),'hex')
  and n.ended_at is null and n.withdrawn_at is null
  and (n.asked_by_agent is not null or m.person_id is not null and public.agent_visible_to(n.company_id, n.person_id, n.agent_id));
$$;
revoke all on function public.plan_board_mention_granted(text) from public, anon, authenticated, plan_board;
grant execute on function public.plan_board_mention_granted(text) to service_role;
