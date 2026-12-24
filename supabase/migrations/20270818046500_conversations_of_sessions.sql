-- #4650: the server's: as a web process starts, the Conversations of one Company on the stored sessions its Engine runs a
-- Turn on, each with its Agent and the profile it runs on, so their Turns are followed again with no page open
-- (lib/conversation-turns-resume.mjs). The table itself stays closed to the service role, whose own read of it was refused.
create function public.conversations_of_sessions(c uuid, sessions text[])
returns table(conversation uuid, agent uuid, session text, profile text)
language sql stable security definer set search_path='' as $$
 select v.id,v.agent_id,v.hermes_session_id,a.profile from public.conversations v
  join public.hermes_agents a on a.id=v.agent_id and a.company_id=v.company_id
  where v.company_id=c and v.hermes_session_id=any(sessions) and a.profile is not null
  order by v.id;
$$;
revoke all on function public.conversations_of_sessions(uuid,text[]) from public,anon,authenticated;
grant execute on function public.conversations_of_sessions(uuid,text[]) to service_role;
