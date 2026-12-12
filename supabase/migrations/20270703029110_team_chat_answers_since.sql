-- #2911 (#2834; ADR 0041 items 6 and 7): who answered an Agent's Team chat questions and Permission requests since a moment, for
-- a reader who may see the Agent. The Engine's session keeps a past prompt's call and result with no prompt id on either, so the
-- Team chat's reader joins the rows to the cards by the moment (lib/team-chat-answers.mjs), as a stop's are
-- (team_chat_stops_since). The name is read through the row, so a Member who left the Company keeps it beside what they answered.
--
-- Only adds (ADR 0023): the previous release does not call it.

create function public.team_chat_answers_since(c uuid, agent uuid, since timestamptz) returns table(prompt_id text, answered_at timestamptz, name text)
language sql stable security definer set search_path='' as $$
 select a.prompt_id, a.created_at, p.name from public.team_chat_answers a join public.people p on p.id=a.person_id
  where a.company_id=c and a.agent_id=team_chat_answers_since.agent and a.created_at>=team_chat_answers_since.since
   and public.can_see_agent(c, team_chat_answers_since.agent)
  order by a.created_at;
$$;
revoke all on function public.team_chat_answers_since(uuid,uuid,timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.team_chat_answers_since(uuid,uuid,timestamptz) to authenticated;
