-- #3122 (findings of #3118): who stopped a Team chat Turn and who answered its prompt are kept with the Bot Chat session the
-- Engine answered from, and read back only for the session the page draws. An Agent moved to another profile or Engine (#2957)
-- has another session: a stop or an answer the old session took never names a line or a card of the one the Agent has now, and
-- two sessions that number their Turns from the start again never let the old receipt hold the new one's key. The session is
-- the Engine's own id of the chat, never words of it.
--
-- Only adds (ADR 0023): a receipt kept before this, or written by the previous release's functions, has the empty session and is
-- read beside every session's, as before. The previous release's writers and readers keep their signatures; its writers keep
-- receipts with the empty session, and its readers read every session's receipts of the Agent, as they read every receipt
-- before (a prompt's id may now have a row in each of two sessions). This release's take the session as one more argument.

alter table public.team_chat_stops add column session_id text not null default '';
alter table public.team_chat_stops add constraint team_chat_stops_session check (session_id ~ '^[A-Za-z0-9_.:-]{0,200}$');
alter table public.team_chat_stops drop constraint team_chat_stops_pkey;
alter table public.team_chat_stops add constraint team_chat_stops_pkey primary key (agent_id, session_id, execution_generation);
comment on column public.team_chat_stops.session_id is 'The Bot Chat session the Engine stopped the Turn in (#3122); empty for a stop kept before it was named.';

alter table public.team_chat_answers add column session_id text not null default '';
alter table public.team_chat_answers add constraint team_chat_answers_session check (session_id ~ '^[A-Za-z0-9_.:-]{0,200}$');
alter table public.team_chat_answers drop constraint team_chat_answers_pkey;
alter table public.team_chat_answers add constraint team_chat_answers_pkey primary key (agent_id, session_id, prompt_id);
comment on column public.team_chat_answers.session_id is 'The Bot Chat session the Engine took the answer in (#3122); empty for an answer kept before it was named.';

-- Who stopped one Turn of one session, written by gtmworks's server alone, with the same checks as the previous release's
-- writer. A session the route did not name is kept empty, as before.
create function public.write_team_chat_stop(c uuid, agent uuid, person uuid, generation bigint, session text) returns void
language plpgsql security definer set search_path='' as $$
declare kept text := coalesce(write_team_chat_stop.session,'');
begin
 if not exists(select 1 from public.members m where m.company_id=c and m.person_id=write_team_chat_stop.person and m.removed_at is null and m.role<>'viewer') then
  raise exception 'teamChatNotAllowed' using errcode='42501';
 end if;
 if generation is null or generation < 0 then raise exception 'teamChatStopInvalid' using errcode='22023'; end if;
 if kept !~ '^[A-Za-z0-9_.:-]{0,200}$' then raise exception 'teamChatStopInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.hermes_agents h where h.id=write_team_chat_stop.agent and h.company_id=c)
  or not public.agent_visible_to(c,write_team_chat_stop.person,write_team_chat_stop.agent) then
  raise exception 'teamChatNotFound' using errcode='P0002';
 end if;
 insert into public.team_chat_stops(company_id,agent_id,person_id,execution_generation,session_id)
  values (c,write_team_chat_stop.agent,write_team_chat_stop.person,write_team_chat_stop.generation,kept)
  on conflict on constraint team_chat_stops_pkey do update
   set person_id=excluded.person_id, created_at=excluded.created_at
   where public.team_chat_stops.created_at < now() - interval '1 minute';
end $$;
revoke all on function public.write_team_chat_stop(uuid,uuid,uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.write_team_chat_stop(uuid,uuid,uuid,bigint,text) to service_role;

-- The stops of one session of an Agent's Team chat since a moment, with the Member's name, for a reader who may see the Agent:
-- the session's own and those kept before a session was named.
create function public.team_chat_stops_since(c uuid, agent uuid, since timestamptz, session text) returns table(execution_generation bigint, stopped_at timestamptz, name text)
language sql stable security definer set search_path='' as $$
 select s.execution_generation, s.created_at, p.name from public.team_chat_stops s join public.people p on p.id=s.person_id
  where s.company_id=c and s.agent_id=team_chat_stops_since.agent and s.created_at>=team_chat_stops_since.since
   and s.session_id in (coalesce(team_chat_stops_since.session,''),'')
   and public.can_see_agent(c, team_chat_stops_since.agent)
  order by s.created_at;
$$;
revoke all on function public.team_chat_stops_since(uuid,uuid,timestamptz,text) from public, anon, authenticated, service_role;
grant execute on function public.team_chat_stops_since(uuid,uuid,timestamptz,text) to authenticated;

-- Who answered one prompt of one session, written by gtmworks's server alone once the Engine took the answer, with the same
-- checks as the previous release's writer. The first answer settles a prompt, so the first row keeps its name.
create function public.write_team_chat_answer(c uuid, agent uuid, person uuid, prompt text, session text) returns void
language plpgsql security definer set search_path='' as $$
declare kept text := coalesce(write_team_chat_answer.session,'');
begin
 if not exists(select 1 from public.members m where m.company_id=c and m.person_id=write_team_chat_answer.person and m.removed_at is null and m.role<>'viewer') then
  raise exception 'teamChatNotAllowed' using errcode='42501';
 end if;
 if prompt is null or prompt !~ '^[A-Za-z0-9_@-]{1,120}$' or kept !~ '^[A-Za-z0-9_.:-]{0,200}$' then raise exception 'teamChatAnswerInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.hermes_agents h where h.id=write_team_chat_answer.agent and h.company_id=c)
  or not public.agent_visible_to(c,write_team_chat_answer.person,write_team_chat_answer.agent) then
  raise exception 'teamChatNotFound' using errcode='P0002';
 end if;
 insert into public.team_chat_answers(company_id,agent_id,person_id,prompt_id,session_id)
  values (c,write_team_chat_answer.agent,write_team_chat_answer.person,write_team_chat_answer.prompt,kept)
  on conflict on constraint team_chat_answers_pkey do nothing;
end $$;
revoke all on function public.write_team_chat_answer(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.write_team_chat_answer(uuid,uuid,uuid,text,text) to service_role;

-- Who answered the prompts named in one session, for a reader who may see the Agent.
create function public.team_chat_answers_of(c uuid, agent uuid, prompts text[], session text) returns table(prompt_id text, answered_at timestamptz, name text)
language sql stable security definer set search_path='' as $$
 select a.prompt_id, a.created_at, p.name from public.team_chat_answers a join public.people p on p.id=a.person_id
  where a.company_id=c and a.agent_id=team_chat_answers_of.agent and a.prompt_id=any(team_chat_answers_of.prompts)
   and a.session_id=coalesce(team_chat_answers_of.session,'')
   and public.can_see_agent(c, team_chat_answers_of.agent);
$$;
revoke all on function public.team_chat_answers_of(uuid,uuid,text[],text) from public, anon, authenticated, service_role;
grant execute on function public.team_chat_answers_of(uuid,uuid,text[],text) to authenticated;

-- Who answered one session's prompts since a moment, for a reader who may see the Agent: the session's own and those kept
-- before a session was named.
create function public.team_chat_answers_since(c uuid, agent uuid, since timestamptz, session text) returns table(prompt_id text, answered_at timestamptz, name text)
language sql stable security definer set search_path='' as $$
 select a.prompt_id, a.created_at, p.name from public.team_chat_answers a join public.people p on p.id=a.person_id
  where a.company_id=c and a.agent_id=team_chat_answers_since.agent and a.created_at>=team_chat_answers_since.since
   and a.session_id in (coalesce(team_chat_answers_since.session,''),'')
   and public.can_see_agent(c, team_chat_answers_since.agent)
  order by a.created_at;
$$;
revoke all on function public.team_chat_answers_since(uuid,uuid,timestamptz,text) from public, anon, authenticated, service_role;
grant execute on function public.team_chat_answers_since(uuid,uuid,timestamptz,text) to authenticated;
