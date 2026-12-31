-- #5828 (a finding of #5813): who stopped a Team chat Turn may be kept late, once the watch of a chat whose connection dropped
-- as the Stop was sent (#5807) is attached again. The stop is joined to the Engine's line by its moment
-- (lib/team-chat-stops.mjs), so this release's writer takes how long before the write the Stop was sent, and keeps that moment;
-- with none it is the write's own. It is a length of time and no moment, since the web server's clock may not be the database's.
-- It is held to the last five minutes, more than a lost Stop is waited for, and never a moment to come.
--
-- Only adds (ADR 0023): the previous release's writers keep their signatures and their meaning.

create function public.write_team_chat_stop(c uuid, agent uuid, person uuid, generation bigint, session text, ago interval) returns void
language plpgsql security definer set search_path='' as $$
declare kept text := coalesce(write_team_chat_stop.session,''); since interval := coalesce(write_team_chat_stop.ago,interval '0');
begin
 if not exists(select 1 from public.members m where m.company_id=c and m.person_id=write_team_chat_stop.person and m.removed_at is null and m.role<>'viewer') then
  raise exception 'teamChatNotAllowed' using errcode='42501';
 end if;
 if generation is null or generation < 0 then raise exception 'teamChatStopInvalid' using errcode='22023'; end if;
 if kept !~ '^[A-Za-z0-9_.:-]{0,200}$' then raise exception 'teamChatStopInvalid' using errcode='22023'; end if;
 if since < interval '0' or since > interval '5 minutes' then raise exception 'teamChatStopInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.hermes_agents h where h.id=write_team_chat_stop.agent and h.company_id=c)
  or not public.agent_visible_to(c,write_team_chat_stop.person,write_team_chat_stop.agent) then
  raise exception 'teamChatNotFound' using errcode='P0002';
 end if;
 insert into public.team_chat_stops(company_id,agent_id,person_id,execution_generation,session_id,created_at)
  values (c,write_team_chat_stop.agent,write_team_chat_stop.person,write_team_chat_stop.generation,kept,now()-since)
  -- A row a minute older than this stop is another Turn's that held the same number; one nearer is this Turn's, whose name stays
  -- however late this one is written.
  on conflict on constraint team_chat_stops_pkey do update
   set person_id=excluded.person_id, created_at=excluded.created_at
   where public.team_chat_stops.created_at < excluded.created_at - interval '1 minute';
end $$;
revoke all on function public.write_team_chat_stop(uuid,uuid,uuid,bigint,text,interval) from public,anon,authenticated;
grant execute on function public.write_team_chat_stop(uuid,uuid,uuid,bigint,text,interval) to service_role;
