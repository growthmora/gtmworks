-- #3028 (was #2925): the send's check says whether it wrote the Conversation's row (`made`), so a send refused before
-- the Engine took it lets that row go (drop_unsent_conversation, 20270706030282_unsent_conversation_dropped.sql).
--
-- A cutover (ADR 0023): start_engine_conversation was last made by 20270519000001_conversation_archive_in_engine_cutover.sql,
-- which an install applies once its release answers; this one is applied the same way, after it. The release it replaces
-- reads no `made` and lets nothing go.
create or replace function public.start_engine_conversation(c uuid, conversation uuid, agent uuid, message text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare existing public.conversations; chosen public.hermes_agents; held text; made boolean:=false;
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
  held := existing.hermes_session_id; made := true;
 else
  -- Writing in an archived Conversation brings it back in its Engine (lib/conversation-session-marks.ts, unarchiveOnWrite).
  -- #3028: a send that finds the row always moves last_message_at past created_at, even when its transaction began no
  -- later than the send that wrote the row (now() is the transaction's start, not the lock's), so a refused first send
  -- never lets go a row a later send took (drop_unsent_conversation).
  update public.conversations set hermes_session_id=coalesce(hermes_session_id,'gtmworks-'||gen_random_uuid()::text),
   last_message_at=greatest(last_message_at,now(),created_at+interval '1 microsecond')
   where id=conversation returning hermes_session_id into held;
 end if;
 return jsonb_build_object('state','engine','agent',agent,'session',held,
  'note',(select n.note from public.member_notes n where n.company_id=c and n.person_id=auth.uid()),
  'owner',public.may_use_lead_tools(c,agent,auth.uid()),
  -- #3028 (#2925): this call wrote the row, so a send refused before the Engine took it lets it go (drop_unsent_conversation).
  'made',made)
  || case when existing.lead_opening then jsonb_build_object('opening',jsonb_build_object(
   'owner',(select split_part(p.name,' ',1) from public.people p where p.id=auth.uid()),
   'language',(select p.language from public.people p where p.id=auth.uid()),
   'lead',chosen.name,'company',(select o.name from public.companies o where o.id=c))) else '{}'::jsonb end;
end $$;
