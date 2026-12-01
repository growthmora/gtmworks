-- #1098 (spec #1089, ADR 0036 item 3), the cutover (ADR 0023): the release this one replaced has stopped serving, and with
-- it the worker loop that carried the row's archive mark to the Engine. The mark is the Engine session's own, so the three
-- functions this release calls stop reading and writing gtmworks's copy of it:
--
-- - log_conversations_archived only logs who archived or restored each Conversation (conversation_archives and its
--   Activity log row); it no longer clears the row's mark, which nothing writes any more.
-- - conversation_archive_stops names what archiving would stop in each of the person's Conversations chosen, whatever
--   the row's old mark says: a Conversation archived in its Engine is not offered to be archived again.
-- - start_engine_conversation no longer clears the row's mark nor logs a restore from it: writing in an archived
--   Conversation clears its session's mark in the Engine, and logs nothing (the person wrote, they did not restore).
--
-- Nothing is dropped and no row is changed: the five columns and the previous release's six functions stay for their
-- removal spec (ADR 0036 item 6).
--
-- What this leaves behind, knowingly: a mark the previous release's loop had not yet carried when it stopped (its Engine
-- not answering in those seconds, or a Conversation whose first Run had not made its session) is not carried by anyone,
-- since no copy is read any more; that Conversation shows as not archived and its person can archive it again. The
-- loop carried a mark within 5 seconds of an Engine answering, and a session never made leaves the lists within 10
-- minutes (lib/conversation-list.ts, youngFor), so the rows it can touch are the few of that moment.

-- A cutover never lands in the transaction that applied its first step. An installer from before ADR 0023 applies every
-- migration in one transaction before it starts anything: it fails here, the whole transaction rolls back, and the
-- release it runs keeps serving on the schema it was built for.
do $$ begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  if exists(select 1 from gtmworks_install.schema_migrations m where m.name='20270518000000_conversation_archive_in_engine.sql' and m.xmin=pg_current_xact_id()::xid) then
   raise exception 'This update is finished by the installer it downloaded: run sh scripts/install.sh update again. The database and the running release were not changed.';
  end if;
 end if;
end $$;

create or replace function public.log_conversations_archived(c uuid, chats uuid[], archived boolean) returns setof uuid
language plpgsql security definer set search_path='' as $$
declare v uuid;
begin
 if auth.uid() is null or not public.is_member(c) then raise exception 'conversationArchiveNotAllowed' using errcode='42501'; end if;
 for v in select o.id from public.own_conversations(c) o where o.id=any(chats) order by o.id loop
  perform public.log_conversation_archive(v,archived,auth.uid());
  return next v;
 end loop;
end $$;
comment on function public.log_conversations_archived(uuid,uuid[],boolean) is
 'Logs who archived or restored each of the person''s Conversations; the mark is the Engine session''s own (#1098).';

create or replace function public.conversation_archive_stops(c uuid, chats uuid[]) returns table(conversation uuid, kind text, agent text, agent_id uuid)
language sql stable security definer set search_path='' as $$
 select v.id, s.kind, s.agent_name, s.agent_id
 from public.own_conversations(c) v cross join lateral public.conversation_work_stops(v.id) s
 where v.id=any(chats)
 order by v.id, array_position(array['run','question','permission','hand'],s.kind);
$$;

create or replace function public.start_engine_conversation(c uuid, conversation uuid, agent uuid, message text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare existing public.conversations; chosen public.hermes_agents; held text;
begin
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if conversation is null or message is null then raise exception 'conversationNotFound' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('conversation_turn:'||conversation::text,0));
 select * into existing from public.conversations where id=conversation;
 if found then
  if existing.person_id<>auth.uid() or existing.company_id<>c or existing.agent_id is null then raise exception 'conversationNotFound' using errcode='P0002'; end if;
  agent := existing.agent_id;
 end if;
 select * into chosen from public.hermes_agents where id=agent and company_id=c;
 if not found or not public.agent_visible_to(c,auth.uid(),agent) then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 if (select a.person from public.conversation_addressee(c,message) a limit 1) is not null then
  raise exception 'conversationAddressedOnEngine' using errcode='22023';
 end if;
 if existing.id is null then
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,last_message_at)
   values(conversation,c,auth.uid(),agent,chosen.name,'gtmworks-'||gen_random_uuid()::text,now())
   returning * into existing;
  held := existing.hermes_session_id;
 else
  -- Writing in an archived Conversation brings it back in its Engine (lib/conversation-session-marks.ts, unarchiveOnWrite).
  update public.conversations set hermes_session_id=coalesce(hermes_session_id,'gtmworks-'||gen_random_uuid()::text),
   last_message_at=greatest(last_message_at,now())
   where id=conversation returning hermes_session_id into held;
 end if;
 return jsonb_build_object('state','engine','agent',agent,'session',held,
  'note',(select n.note from public.member_notes n where n.company_id=c and n.person_id=auth.uid()),
  'owner',public.may_use_lead_tools(c,agent,auth.uid()))
  || case when existing.lead_opening then jsonb_build_object('opening',jsonb_build_object(
   'owner',(select split_part(p.name,' ',1) from public.people p where p.id=auth.uid()),
   'language',(select p.language from public.people p where p.id=auth.uid()),
   'lead',chosen.name,'company',(select o.name from public.companies o where o.id=c))) else '{}'::jsonb end;
end $$;
