-- #4510: the row checks of a Member and of an Agent they see are planned once a session, not once a row.
-- is_member, agent_visible_to, can_see_agent and is_company_owner stand in the read policies of 45 tables, so a read asks
-- them for each row. Written in SQL with their own search_path they can be neither inlined nor kept planned: Postgres
-- plans their queries again on every call, which was most of the time of a read (60 Conversations: 10.6 ms, of which the rows
-- themselves 0.1). PL/pgSQL keeps a function's plans for the session. Each says exactly what it said, with the same
-- owner, rights, volatility and search_path; `create or replace` keeps its grants, and no policy changes.
create or replace function public.is_member(target_company uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
begin
 return exists (select 1 from public.members where company_id=target_company and person_id=auth.uid() and removed_at is null);
end $$;

create or replace function public.agent_visible_to(c uuid, person uuid, agent uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
begin
 return agent is null
  or not exists(select 1 from public.hermes_agents h where h.id=agent and h.company_id=c and not h.is_default)
  or exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null and m.role='owner')
  or exists(select 1 from public.member_agent_access a where a.company_id=c and a.person_id=person and a.agent_id=agent);
end $$;

create or replace function public.can_see_agent(c uuid, agent uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
begin
 return public.is_member(c) and public.agent_visible_to(c,auth.uid(),agent);
end $$;

create or replace function public.is_company_owner(c uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
begin
 return exists(select 1 from public.members where company_id=c and person_id=auth.uid() and removed_at is null and role='owner');
end $$;
