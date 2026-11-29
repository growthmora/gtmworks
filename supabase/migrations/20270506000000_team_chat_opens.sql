-- #1028 (spec #1017; ADR 0037): when each Member last opened each Agent's team chat, so the sidebar marks the chat when
-- its last message is newer. The chat is the Engine's Bot Chat; the time of its last message is read from the Engine with
-- the sidebar's own reads, and nothing else of the chat is kept here: no message, no text, no session id. A Member who
-- left keeps their name over what they wrote (team_chat_writer_names, at the end).
--
-- Only adds (ADR 0023): the previous release knows no mark and reads nothing of this table.

create table public.team_chat_opens (
 company_id uuid not null references public.companies(id) on delete cascade,
 person_id uuid not null references public.people(id) on delete cascade,
 agent_id uuid not null,
 opened_at timestamptz not null default now(),
 primary key (person_id, agent_id),
 foreign key (company_id, agent_id) references public.hermes_agents(company_id, id) on delete cascade
);
create index team_chat_opens_agent on public.team_chat_opens (company_id, agent_id);

-- Read and written by the two functions below only, each as the signed-in Member for their own rows.
alter table public.team_chat_opens enable row level security;
revoke all on table public.team_chat_opens from anon, authenticated, service_role;

-- The signed-in Member opened an Agent's team chat: any Member who is shown the Agent, a Viewer too, since they read it.
-- `seen` is when the read they saw began, so a message that arrived during it stays new; never later than now. A time
-- never moves back. False for an Agent they are not shown.
create function public.open_team_chat(c uuid, agent uuid, seen timestamptz default now()) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not exists(select 1 from public.hermes_agents h where h.id=open_team_chat.agent and h.company_id=c)
  or not public.can_see_agent(c, open_team_chat.agent) then return false; end if;
 insert into public.team_chat_opens(company_id, person_id, agent_id, opened_at)
  values (c, auth.uid(), open_team_chat.agent, least(coalesce(open_team_chat.seen, now()), now()))
  on conflict (person_id, agent_id) do update set opened_at=greatest(public.team_chat_opens.opened_at, excluded.opened_at);
 return true;
end $$;
revoke all on function public.open_team_chat(uuid,uuid,timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.open_team_chat(uuid,uuid,timestamptz) to authenticated;

-- When the signed-in Member last opened each team chat of the Company's Agents they are shown.
create function public.team_chat_opened(c uuid) returns table(agent uuid, opened_at timestamptz)
language sql stable security definer set search_path='' as $$
 select o.agent_id, o.opened_at from public.team_chat_opens o
  where o.company_id=c and o.person_id=auth.uid() and public.can_see_agent(c, o.agent_id);
$$;
revoke all on function public.team_chat_opened(uuid) from public, anon, authenticated, service_role;
grant execute on function public.team_chat_opened(uuid) to authenticated;

-- The name over each person's message in a team chat, read through its writer's row: a Member removed from the Company
-- keeps their name over what they wrote, though the people a reader may list no longer hold them (members'
-- active_member_read). Only the rows of an Agent the reader is shown are answered, and only the name.
create function public.team_chat_writer_names(c uuid, agent uuid, deliveries text[]) returns table(delivery_id text, name text)
language sql stable security definer set search_path='' as $$
 select w.delivery_id, p.name from public.team_chat_writers w join public.people p on p.id=w.person_id
  where w.company_id=c and w.agent_id=team_chat_writer_names.agent and w.delivery_id=any(deliveries)
   and public.can_see_agent(c, team_chat_writer_names.agent);
$$;
revoke all on function public.team_chat_writer_names(uuid,uuid,text[]) from public, anon, authenticated, service_role;
grant execute on function public.team_chat_writer_names(uuid,uuid,text[]) to authenticated;
