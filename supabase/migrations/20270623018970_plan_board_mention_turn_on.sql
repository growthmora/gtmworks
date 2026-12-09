-- #1897: a mention asked before the Plan board was turned off, then turned on again before the worker next read it,
-- must keep neither its Run nor its grant: it was asked under a turn-on that ended, not under the one now. The act
-- functions already require it (20270620013850_plan_board_agent_acts.sql); the mention ones require the same here.
--
-- `company_addons.changed_at` moves on every turn-off and turn-on, so a mention asked at or after it was asked under
-- the turn-on now. The gate passes that time as the turn-on of the request (`plan_board_on`), and an old mention's
-- writes must not pass it. A mention asked before is refused by the worker, which closes it and takes its grant back,
-- and its grant answers nothing meanwhile.

-- The worker's open mentions, as before, but one asked before the Plan board was last turned on is refused too: the
-- turn-on it was asked under has ended.
create or replace function public.plan_board_mention_work(after uuid default null) returns table(id uuid, company_id uuid, agent_id uuid, person_id uuid, board_id uuid,
 card_id uuid, comment_id uuid, session text, run text, input text, started_at timestamptz, asked_at timestamptz, profile text, allowed boolean)
language sql stable security definer set search_path='' as $$
 select n.id, n.company_id, n.agent_id, n.person_id, n.board_id, n.card_id, n.comment_id, n.session, n.run, n.input, n.started_at, n.asked_at, coalesce(n.profile, a.profile),
  n.withdrawn_at is null
   and exists(select 1 from public.members m where m.company_id=n.company_id and m.person_id=n.person_id and m.removed_at is null)
   and public.agent_visible_to(n.company_id, n.person_id, n.agent_id)
   and exists(select 1 from public.company_addons o join public.install_addons i on i.addon=o.addon and i.version is not null
    where o.company_id=n.company_id and o.addon='plan-board' and o.turned_on and (o.changed_at is null or n.asked_at>=o.changed_at))
 from public.plan_board_mentions n join public.hermes_agents a on a.id=n.agent_id
 where n.ended_at is null and (after is null or n.id>after) order by n.id limit 200;
$$;
revoke all on function public.plan_board_mention_work(uuid) from public, anon, authenticated, plan_board;
grant execute on function public.plan_board_mention_work(uuid) to service_role;

-- What a mention's grant reaches, as before, but only under the turn-on the mention was asked in: a mention asked
-- before the Plan board was last turned on keeps no grant.
create or replace function public.plan_board_mention_granted(asked text) returns table(mention uuid, company_id uuid, slug text, board_id uuid,
 card_id uuid, agent_id uuid, person_id uuid, role text, language text, theme text, turned_on timestamptz)
language sql stable security definer set search_path='' as $$
 select n.id, n.company_id, c.slug, n.board_id, n.card_id, n.agent_id, n.person_id, m.role::text, p.language, p.theme, o.changed_at
 from public.plan_board_mentions n
 join public.companies c on c.id=n.company_id
 join public.members m on m.company_id=n.company_id and m.person_id=n.person_id and m.removed_at is null
 join public.people p on p.id=n.person_id
 join public.company_addons o on o.company_id=n.company_id and o.addon='plan-board' and o.turned_on
  and (o.changed_at is null or n.asked_at>=o.changed_at)
 join public.install_addons i on i.addon=o.addon and i.version is not null
 where asked ~ '^[A-Za-z0-9_-]{43}$' and n.grant_hash=encode(pg_catalog.sha256(convert_to(asked,'UTF8')),'hex')
  and n.ended_at is null and n.withdrawn_at is null and public.agent_visible_to(n.company_id, n.person_id, n.agent_id);
$$;
revoke all on function public.plan_board_mention_granted(text) from public, anon, authenticated, plan_board;
grant execute on function public.plan_board_mention_granted(text) to service_role;
