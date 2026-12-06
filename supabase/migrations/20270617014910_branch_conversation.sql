-- #1491: a person branches a new private Conversation of their own from a reply, with the same Agent. The Engine makes
-- the new session (session.branch copies the messages up to the reply and names its parent, ADR 0046); gtmworks keeps
-- only the row that says whose it is, as for any Conversation (ADR 0033): its person, its Agent and its session, nothing
-- of where it parts, which the Engine's session keeps.
--
-- branch_conversation is the server's alone, as hold_conversation_session: the session it keeps is the one the Engine
-- answered session.branch with, never one a caller names, so no Member can point a row of theirs at another person's
-- session. It holds the new row to the original's: the Company's Conversations run on the Engine's socket, the person is
-- an active Member who may write, the original is their own Conversation in this Company with an Agent they still see,
-- and no other row holds the session; the new row takes that Agent. The same request asked again (its answer lost)
-- answers the row it wrote, and an id another row holds is never taken over.
--
-- Only adds (ADR 0023): one function; the previous release reads nothing of it.
create or replace function public.branch_conversation(c uuid, person uuid, original uuid, conversation uuid, session text) returns boolean
 language plpgsql security definer set search_path='' as $$
declare o public.conversations;
begin
 if person is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null and m.role<>'viewer')
  then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if not exists(select 1 from public.companies k where k.id=c and k.conversation_socket) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if conversation is null or session is null or session !~ '^[A-Za-z0-9_.:-]{1,200}$' then raise exception 'conversationNotFound' using errcode='22023'; end if;
 select * into o from public.conversations where id=original;
 if not found or o.person_id<>person or o.company_id<>c or o.agent_id is null or not public.agent_visible_to(c,person,o.agent_id) then
  raise exception 'conversationNotFound' using errcode='P0002'; end if;
 if exists(select 1 from public.conversations v where v.hermes_session_id=session and v.id<>conversation) then return false; end if;
 insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,last_message_at)
  values(conversation,c,person,o.agent_id,o.agent_name,session,now())
  on conflict (id) do nothing;
 return exists(select 1 from public.conversations v where v.id=conversation and v.person_id=person and v.company_id=c and v.agent_id=o.agent_id and v.hermes_session_id=session);
end $$;
comment on function public.branch_conversation(uuid,uuid,uuid,uuid,text) is 'A Conversation branched from one of the person''s own (#1491): its row, on the session the Engine made; the server''s alone.';
revoke all on function public.branch_conversation(uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.branch_conversation(uuid,uuid,uuid,uuid,text) to service_role;
