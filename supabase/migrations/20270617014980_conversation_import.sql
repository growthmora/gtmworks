-- #1498 (spec #1460, story 86): a person brings a session from Claude Code or Codex into a private Conversation. The Engine
-- imports the log into the Agent's profile as a session (session.foreign.import, docs/engine-probes/conversation-socket.md
-- section 12), and the database keeps what is about people: the new Conversation is the person's own, with the Agent
-- they chose, on the session the Engine made.
--
-- import_engine_conversation writes that row, checked as a send is: an active Member who may write, an Agent they see,
-- and a Company whose Conversations run on the Engine's socket (#1473), since the Run API refuses a turn on an imported
-- session (line 12.9). Only the server calls it, naming the person, as it does hold_conversation_session: the session id
-- is the one the Engine's import answered the server, never one a person names, so no one binds a session of the
-- Agent's profile they were not given to a Conversation of their own. The Engine keeps one import of a foreign session
-- per profile and answers a second with the first (lines 12.10 and 12.11): a session a Conversation already holds is
-- answered as that Conversation to its own person with its own Agent, refused to anyone else (conversationImportTaken),
-- who would otherwise read another person's Conversation, and refused with another Agent sharing that profile
-- (conversationImportElsewhere), which the Engine cannot give a session of its own. The same Conversation id asked
-- again with the same session answers it again, so a lost answer is retried safely.
--
-- Only adds (ADR 0023): one function; the previous release calls nothing new.
create or replace function public.import_engine_conversation(c uuid, person uuid, conversation uuid, agent uuid, session text) returns uuid
 language plpgsql security definer set search_path='' as $$
declare chosen public.hermes_agents; held public.conversations;
begin
 if person is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null and m.role<>'viewer') then
  raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if conversation is null or session is null or session !~ '^[A-Za-z0-9_.:-]{1,200}$' then raise exception 'conversationFailed' using errcode='22023'; end if;
 if not coalesce((select o.conversation_socket from public.companies o where o.id=c),false) then raise exception 'conversationImportOff' using errcode='55000'; end if;
 select * into chosen from public.hermes_agents where id=agent and company_id=c;
 if not found or not public.agent_visible_to(c,person,agent) then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 perform pg_advisory_xact_lock(hashtextextended('conversation_import:'||c::text||':'||session,0));
 select * into held from public.conversations where company_id=c and hermes_session_id=session order by created_at limit 1;
 if found then
  if held.person_id is distinct from person then raise exception 'conversationImportTaken' using errcode='23505'; end if;
  if held.agent_id is distinct from agent then raise exception 'conversationImportElsewhere' using errcode='23505'; end if;
  return held.id;
 end if;
 -- A Conversation id already taken, by a row of any session, is not this import's: the lock is the session's, so the id
 -- is settled by the insert itself.
 insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,last_message_at)
  values(conversation,c,person,agent,chosen.name,session,now())
  on conflict (id) do nothing;
 if not found then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 return conversation;
end $$;
comment on function public.import_engine_conversation(uuid,uuid,uuid,uuid,text) is 'A session imported from another app, as the person''s own Conversation with the Agent they chose (#1498); the server''s alone.';
revoke all on function public.import_engine_conversation(uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.import_engine_conversation(uuid,uuid,uuid,uuid,text) to service_role;
