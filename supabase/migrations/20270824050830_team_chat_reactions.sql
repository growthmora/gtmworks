-- #5083: who reacted to which message of an Agent's Team chat, and with which of the six. Hermes keeps one reaction a message for all
-- the people of a chat together and no name, so the Members' own are gtmworks's, one row for a person and a message: another reaction
-- takes the place of theirs, and one taken off leaves its row with none, so a page that is open learns of it. The Agent's own reaction
-- stays the Engine's. No text of any message is kept, nor the chat's session: a message is known by the number the page draws it by,
-- made from the Engine's own id of it (lib/team-chat.ts idOf), which stays as the Agent's session moves or is compressed.
--
-- Only adds (ADR 0023): the previous release reads nothing of this table.

create table public.team_chat_reactions (
 company_id uuid not null references public.companies(id) on delete cascade,
 agent_id uuid not null references public.hermes_agents(id) on delete cascade,
 message_id bigint not null,
 person_id uuid not null references public.people(id) on delete cascade,
 reaction text,
 -- The Agent of the chat wrote the message, so it is told of the reaction with the next one sent.
 of_agent boolean not null,
 changed_at timestamptz not null default clock_timestamp(),
 -- The send key of the message the Agent was told of it with; none while it waits to be told.
 told_with text,
 primary key (agent_id, message_id, person_id),
 constraint team_chat_reactions_message check (message_id>=0),
 constraint team_chat_reactions_reaction check (reaction in ('good','notRight','love','done','looking','idea')),
 constraint team_chat_reactions_told check (told_with ~ '^[A-Za-z0-9_-]{1,120}$')
);

create index team_chat_reactions_changed on public.team_chat_reactions (agent_id, changed_at);
create index team_chat_reactions_untold on public.team_chat_reactions (agent_id, changed_at) where of_agent and told_with is null and reaction is not null;

alter table public.team_chat_reactions enable row level security;

-- A Member reads the rows of the Agents they may see; nobody edits them. There is no insert, update or delete policy: a row is
-- written by the function below, which is the server's way, and read through the next, which names the Member.
create policy team_chat_reactions_read on public.team_chat_reactions for select to authenticated
 using (public.can_see_agent(company_id, agent_id));

revoke all on table public.team_chat_reactions from anon, authenticated;
grant select on table public.team_chat_reactions to authenticated;
grant all on table public.team_chat_reactions to service_role;

-- One person's reaction on one message, or none, written by gtmworks's server alone: only it can read in the Engine that the message is
-- in the chat and is not the person's own (lib/team-chat.ts reactInTeamChat), and the route has checked the signed-in Member. This function
-- checks the same of the person it is given: an active Member who is not a Viewer, on an Agent they may see. The same reaction again
-- changes nothing; another one is told to the Agent anew.
create function public.write_team_chat_reaction(c uuid, agent uuid, person uuid, message bigint, reaction text, of_agent boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.members m where m.company_id=c and m.person_id=write_team_chat_reaction.person and m.removed_at is null and m.role<>'viewer') then
  raise exception 'teamChatNotAllowed' using errcode='42501';
 end if;
 if not exists(select 1 from public.hermes_agents h where h.id=write_team_chat_reaction.agent and h.company_id=c)
  or not public.agent_visible_to(c,write_team_chat_reaction.person,write_team_chat_reaction.agent) then
  raise exception 'teamChatNotFound' using errcode='P0002';
 end if;
 if write_team_chat_reaction.reaction is null then
  update public.team_chat_reactions r set reaction=null, told_with=null, changed_at=clock_timestamp()
   where r.agent_id=write_team_chat_reaction.agent and r.message_id=write_team_chat_reaction.message and r.person_id=write_team_chat_reaction.person and r.reaction is not null;
  return;
 end if;
 insert into public.team_chat_reactions as r (company_id,agent_id,message_id,person_id,reaction,of_agent)
  values (c,write_team_chat_reaction.agent,write_team_chat_reaction.message,write_team_chat_reaction.person,write_team_chat_reaction.reaction,write_team_chat_reaction.of_agent)
  on conflict on constraint team_chat_reactions_pkey do update set reaction=excluded.reaction, told_with=null, changed_at=clock_timestamp()
   where r.reaction is distinct from excluded.reaction;
end $$;
revoke all on function public.write_team_chat_reaction(uuid,uuid,uuid,bigint,text,boolean) from public,anon,authenticated;
grant execute on function public.write_team_chat_reaction(uuid,uuid,uuid,bigint,text,boolean) to service_role;

-- What a page draws of them, for a reader who may see the Agent: every reaction on the messages it holds and on any message whose
-- reactions changed `since`, one with none left named with no reaction; which of its messages (`deliveries`) the reader wrote, as nobody
-- reacts to their own; and the moment to ask from next, a little back, so one written while this was read is not missed. A name is
-- read through the row, so a Member who left the Company keeps theirs.
create function public.team_chat_reactions_of(c uuid, agent uuid, messages bigint[], deliveries text[] default '{}', since timestamptz default null) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'at', clock_timestamp()-interval '10 seconds',
  'own', coalesce((select jsonb_agg(w.delivery_id) from public.team_chat_writers w
    where w.company_id=c and w.agent_id=team_chat_reactions_of.agent and w.person_id=auth.uid() and w.delivery_id=any(team_chat_reactions_of.deliveries)),'[]'::jsonb),
  'reactions', coalesce((select jsonb_agg(jsonb_build_object('message',r.message_id,'reaction',r.reaction,'name',p.name,'mine',r.person_id=auth.uid()) order by r.changed_at, r.person_id)
    from public.team_chat_reactions r join public.people p on p.id=r.person_id
    where r.company_id=c and r.agent_id=team_chat_reactions_of.agent
     and (r.message_id=any(team_chat_reactions_of.messages)
      or r.message_id in (select n.message_id from public.team_chat_reactions n where n.agent_id=team_chat_reactions_of.agent and n.changed_at>=team_chat_reactions_of.since))),'[]'::jsonb))
 where public.can_see_agent(c, team_chat_reactions_of.agent);
$$;
revoke all on function public.team_chat_reactions_of(uuid,uuid,bigint[],text[],timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.team_chat_reactions_of(uuid,uuid,bigint[],text[],timestamptz) to authenticated;

-- The reactions on the Agent's own messages it has not been told of, taken by the message about to be sent under `key`: each is told
-- once, by whichever Member writes next, and the same send tried again is given the same ones. The server's alone. At most twenty
-- go with one message, the oldest first; the rest wait for the next.
create function public.take_team_chat_reactions(c uuid, agent uuid, key text) returns table(message bigint, reaction text, name text)
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.team_chat_reactions r where r.company_id=c and r.agent_id=take_team_chat_reactions.agent and r.told_with=take_team_chat_reactions.key) then
  update public.team_chat_reactions r set told_with=take_team_chat_reactions.key
   where (r.agent_id,r.message_id,r.person_id) in (select n.agent_id,n.message_id,n.person_id from public.team_chat_reactions n
     where n.company_id=c and n.agent_id=take_team_chat_reactions.agent and n.of_agent and n.told_with is null and n.reaction is not null
     order by n.changed_at limit 20 for update skip locked);
 end if;
 return query select r.message_id, r.reaction, p.name from public.team_chat_reactions r join public.people p on p.id=r.person_id
  where r.company_id=c and r.agent_id=take_team_chat_reactions.agent and r.told_with=take_team_chat_reactions.key and r.reaction is not null
  order by r.changed_at, r.person_id;
end $$;
revoke all on function public.take_team_chat_reactions(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.take_team_chat_reactions(uuid,uuid,text) to service_role;

-- A message that did not go told the Agent nothing: what it took waits for the next one again.
create function public.untake_team_chat_reactions(c uuid, agent uuid, key text) returns void
language sql security definer set search_path='' as $$
 update public.team_chat_reactions r set told_with=null
  where r.company_id=c and r.agent_id=untake_team_chat_reactions.agent and r.told_with=untake_team_chat_reactions.key;
$$;
revoke all on function public.untake_team_chat_reactions(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.untake_team_chat_reactions(uuid,uuid,text) to service_role;
