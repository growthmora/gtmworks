-- #2082 (spec #2076; ADR 0041 items 5 and 7): who stopped a Turn of an Agent's Team chat. The Turn is the Engine's, stopped
-- through the watch's `session.interrupt` with the Turn's execution generation, and the Engine keeps no person's name, so
-- one row here names the Member for that generation. No text of the chat is kept: the Company, the Agent, the Member, the
-- generation and the moment.
--
-- Only adds (ADR 0023): the previous release knows no Stop in a Team chat and reads nothing of this table.

create table public.team_chat_stops (
 company_id uuid not null references public.companies(id) on delete cascade,
 agent_id uuid not null references public.hermes_agents(id) on delete cascade,
 person_id uuid not null references public.people(id) on delete cascade,
 execution_generation bigint not null,
 created_at timestamptz not null default now(),
 primary key (agent_id, execution_generation),
 constraint team_chat_stops_generation check (execution_generation >= 0)
);

create index team_chat_stops_agent on public.team_chat_stops (company_id, agent_id, created_at);

alter table public.team_chat_stops enable row level security;

-- A Member reads the rows of the Agents they may see; nobody edits them. There is no insert, update or delete policy: a
-- row is written by the function below, which is the server's way, and read through the second, which names the Member.
create policy team_chat_stops_read on public.team_chat_stops for select to authenticated
 using (public.can_see_agent(company_id, agent_id));

revoke all on table public.team_chat_stops from anon, authenticated;
grant select on table public.team_chat_stops to authenticated;
grant all on table public.team_chat_stops to service_role;

-- Who stopped one Turn, written by gtmworks's server alone: the route has already checked the signed-in Member (an active
-- Member who is not a Viewer, on an Agent they may see), and this function checks the same of the person it is given, so a row
-- is never kept for a Viewer, a Member who left or an Agent the person may not see. No signed-in caller has it: a Member's
-- browser cannot write a name beside a Turn. The first stop of a Turn keeps its name: two Members who press Stop together
-- leave the first. A row older than a minute is a Turn of another chat that held the same number (the Engine numbers a chat's
-- Turns from the start again when the chat is made again), and is written over.
create function public.write_team_chat_stop(c uuid, agent uuid, person uuid, generation bigint) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.members m where m.company_id=c and m.person_id=write_team_chat_stop.person and m.removed_at is null and m.role<>'viewer') then
  raise exception 'teamChatNotAllowed' using errcode='42501';
 end if;
 if generation is null or generation < 0 then raise exception 'teamChatStopInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.hermes_agents h where h.id=write_team_chat_stop.agent and h.company_id=c)
  or not public.agent_visible_to(c,write_team_chat_stop.person,write_team_chat_stop.agent) then
  raise exception 'teamChatNotFound' using errcode='P0002';
 end if;
 insert into public.team_chat_stops(company_id,agent_id,person_id,execution_generation)
  values (c,write_team_chat_stop.agent,write_team_chat_stop.person,write_team_chat_stop.generation)
  on conflict on constraint team_chat_stops_pkey do update
   set person_id=excluded.person_id, created_at=excluded.created_at
   where public.team_chat_stops.created_at < now() - interval '1 minute';
end $$;
revoke all on function public.write_team_chat_stop(uuid,uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.write_team_chat_stop(uuid,uuid,uuid,bigint) to service_role;

-- The stops of an Agent's Team chat since a moment, with the name of the Member who made each, for a reader who may see the
-- Agent. The name is read through the row, so a Member who left the Company keeps it beside what they stopped.
create function public.team_chat_stops_since(c uuid, agent uuid, since timestamptz) returns table(execution_generation bigint, stopped_at timestamptz, name text)
language sql stable security definer set search_path='' as $$
 select s.execution_generation, s.created_at, p.name from public.team_chat_stops s join public.people p on p.id=s.person_id
  where s.company_id=c and s.agent_id=team_chat_stops_since.agent and s.created_at>=team_chat_stops_since.since
   and public.can_see_agent(c, team_chat_stops_since.agent)
  order by s.created_at;
$$;
revoke all on function public.team_chat_stops_since(uuid,uuid,timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.team_chat_stops_since(uuid,uuid,timestamptz) to authenticated;
