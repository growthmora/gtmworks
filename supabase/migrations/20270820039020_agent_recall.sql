-- #3902 (ADR 0072): the Conversations an Agent may recall in one chat are the ones its person may read. An Agent's sessions
-- are one store in the Engine, and whose Conversation a session is only this database knows, so the plugin asks here
-- (lib/agent-recall.mjs) with the chat's own session and the ones it goes on from, nearest first.
-- `asking` is the profile the chat runs on, `target` the one whose sessions are read. Answers `own`, the sessions the
-- chat's person may read (conversations_read's rule: their own, an Administrator's the whole Company's, on Agents they see;
-- and the Runs their own mentions of an Agent on a Plan card started), and `others`, every other Conversation's. A chat that is no Conversation (a Team chat, a
-- Routine, a Task), or whose person left, has no person: its answer is read by several, and `own` is empty. Null when the
-- target is another Agent's and not one the person sees.
create function public.agent_recall(c uuid, asking text, sessions text[], target text) returns jsonb
 language plpgsql stable security definer set search_path = '' as $$
declare reader uuid; administrator boolean:=false;
begin
 if c is null or asking is null or target is null then return null; end if;
 select o.person_id into reader from unnest(sessions) with ordinality as asked(session,place)
  join public.conversations o on o.company_id=c and o.hermes_session_id=asked.session order by asked.place limit 1;
 select m.role='owner' into administrator from public.members m where m.company_id=c and m.person_id=reader and m.removed_at is null;
 if not found then reader:=null; administrator:=false; end if;
 if target<>asking and not exists(select 1 from public.hermes_agents a where a.company_id=c and a.profile=target
  and (a.is_default or (reader is not null and public.agent_visible_to(c,reader,a.id)))) then return null; end if;
 return (select jsonb_build_object(
   'own',coalesce(jsonb_agg(o.hermes_session_id) filter (where o.readable),'[]'::jsonb)
    ||coalesce((select jsonb_agg(p.session) from public.plan_board_mentions p where p.company_id=c and p.person_id=reader and p.session is not null),'[]'::jsonb),
   'others',coalesce(jsonb_agg(o.hermes_session_id) filter (where not o.readable),'[]'::jsonb))
  from (select v.hermes_session_id,
    reader is not null and (administrator or v.person_id=reader) and public.agent_visible_to(c,reader,v.agent_id) as readable
   from public.conversations v where v.company_id=c and v.hermes_session_id is not null) o);
end $$;
revoke all on function public.agent_recall(uuid,text,text[],text) from public, anon, authenticated;
grant execute on function public.agent_recall(uuid,text,text[],text) to service_role;
