-- #1694: a Conversation branched from a reply is two writes: the Engine makes the new session (session.branch, ADR 0046),
-- then gtmworks keeps the row that says whose it is (branch_conversation). A write refused or interrupted between them
-- leaves the Engine's copy of the person's history with no row, so no list shows it. The worker's slow check adopts it by
-- making the missing row (lib/conversation-branch-adoption.mjs), and a page that asks its branch again after that must
-- open the adopted Conversation rather than be refused.
--
-- branch_conversation_row is the server's alone, with branch_conversation's rules: an active Member who may write, the
-- original the person's own with an Agent they still see, and no row ever taken over. It answers the id of the row it
-- holds: a session another row of the same person and Agent already
-- holds answers that row's id, so an adoption seen by two workers makes one row, and a branch asked again after its row
-- was adopted opens it; a session another person's or another Agent's row holds answers null. One writer at a time for a
-- session, so two passes that saw the same unlinked copy make one row, and the previous release's branch_conversation
-- takes the same lock while both versions serve. Only adds (ADR 0023): the previous release reads nothing of the new
-- functions, and branch_conversation answers as it did for /bg and the previous app version.
create or replace function public.branch_conversation_row(c uuid, person uuid, original uuid, conversation uuid, session text) returns uuid
 language plpgsql security definer set search_path='' as $$
declare o public.conversations; held public.conversations;
begin
 if person is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null and m.role<>'viewer')
  then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if conversation is null or session is null or session !~ '^[A-Za-z0-9_.:-]{1,200}$' then raise exception 'conversationNotFound' using errcode='22023'; end if;
 select * into o from public.conversations where id=original;
 if not found or o.person_id<>person or o.company_id<>c or o.agent_id is null or not public.agent_visible_to(c,person,o.agent_id) then
  raise exception 'conversationNotFound' using errcode='P0002'; end if;
 -- One row for one session, however many passes or workers ask at once.
 perform pg_advisory_xact_lock(hashtext('branch_conversation:'||session)::bigint);
 select * into held from public.conversations v where v.hermes_session_id=session order by v.created_at, v.id limit 1;
 if found then
  if held.company_id=c and held.person_id=person and held.agent_id=o.agent_id then return held.id; end if;
  return null;
 end if;
 insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,last_message_at)
  values(conversation,c,person,o.agent_id,o.agent_name,session,now())
  on conflict (id) do nothing;
 return (select v.id from public.conversations v where v.id=conversation and v.company_id=c and v.person_id=person and v.agent_id=o.agent_id and v.hermes_session_id=session);
end $$;
comment on function public.branch_conversation_row(uuid,uuid,uuid,uuid,text) is 'The row of a Conversation branched from one of the person''s own (#1491), or of the Engine copy adopted for one (#1694): its id, never a second row for one session; the server''s alone.';

-- The previous release's writer (branch_conversation) takes the same lock as the new one, so an old app's retry and the
-- worker cannot make two rows for one session while both versions serve. Its answers do not change: it still says
-- whether its own row is there, and an adopted row under another id is the person's list to show.
create or replace function public.branch_conversation(c uuid, person uuid, original uuid, conversation uuid, session text) returns boolean
 language plpgsql security definer set search_path='' as $$
declare o public.conversations;
begin
 if person is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null and m.role<>'viewer')
  then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if conversation is null or session is null or session !~ '^[A-Za-z0-9_.:-]{1,200}$' then raise exception 'conversationNotFound' using errcode='22023'; end if;
 select * into o from public.conversations where id=original;
 if not found or o.person_id<>person or o.company_id<>c or o.agent_id is null or not public.agent_visible_to(c,person,o.agent_id) then
  raise exception 'conversationNotFound' using errcode='P0002'; end if;
 perform pg_advisory_xact_lock(hashtext('branch_conversation:'||session)::bigint);
 if exists(select 1 from public.conversations v where v.hermes_session_id=session and v.id<>conversation) then return false; end if;
 insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,last_message_at)
  values(conversation,c,person,o.agent_id,o.agent_name,session,now())
  on conflict (id) do nothing;
 return exists(select 1 from public.conversations v where v.id=conversation and v.person_id=person and v.company_id=c and v.agent_id=o.agent_id and v.hermes_session_id=session);
end $$;

-- The worker's adoption (#1694): the parent is named by its Engine session, which a Conversation row holds, and the
-- orphan by its own. The row's person and Agent are the parent's, and branch_conversation_row keeps it under the same
-- checks (an active Member who may write, an Agent they still see, no row taken over, one row for one session). Null
-- when another person's or Agent's row already holds the orphan; an Engine copy with no parent row is never adopted.
create or replace function public.adopt_branch_conversation(c uuid, parent text, session text, conversation uuid) returns uuid
 language plpgsql security definer set search_path='' as $$
declare o public.conversations;
begin
 if parent is null or session is null or parent !~ '^[A-Za-z0-9_.:-]{1,200}$' or session !~ '^[A-Za-z0-9_.:-]{1,200}$'
  then raise exception 'conversationNotFound' using errcode='22023'; end if;
 select * into o from public.conversations v where v.company_id=c and v.hermes_session_id=parent order by v.created_at, v.id limit 1;
 if not found then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 return public.branch_conversation_row(c,o.person_id,o.id,conversation,session);
end $$;
comment on function public.adopt_branch_conversation(uuid,text,text,uuid) is 'The row made for an Engine branch copy left with no Conversation row (#1694): the parent row''s person and Agent, one row for one session; the worker''s alone.';
revoke all on function public.branch_conversation_row(uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.adopt_branch_conversation(uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.branch_conversation_row(uuid,uuid,uuid,uuid,text) to service_role;
grant execute on function public.adopt_branch_conversation(uuid,text,text,uuid) to service_role;
