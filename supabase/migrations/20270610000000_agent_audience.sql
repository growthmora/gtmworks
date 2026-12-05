-- #1455: whom a new Agent's empty chat says it works with. Its reader may be any Member, and only an Administrator reads
-- other Members' access rows, so the database answers what the line needs and nothing more: whether another active
-- Member sees the Agent, and whether every active Member does. It names and counts no one. Who sees an Agent stays
-- agent_visible_to: an Administrator always, another Member through an access row.
--
-- Only adds (ADR 0023): no table; the previous release does not call it.
create or replace function public.agent_audience(c uuid, agent uuid) returns table(others boolean, everyone boolean)
 language sql stable security definer set search_path='' as $$
 select coalesce(bool_or(m.person_id<>auth.uid() and public.agent_visible_to(c,m.person_id,agent)),false),
  coalesce(bool_and(public.agent_visible_to(c,m.person_id,agent)),false)
 from public.members m where m.company_id=c and m.removed_at is null
 -- An Agent the caller does not see, or no Agent of the Company, answers nothing.
 having public.can_see_agent(c,agent) and exists(select 1 from public.hermes_agents h where h.id=agent and h.company_id=c);
$$;
revoke all on function public.agent_audience(uuid,uuid) from public,anon,service_role;
grant execute on function public.agent_audience(uuid,uuid) to authenticated;
