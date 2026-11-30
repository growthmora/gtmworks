-- #1095 (spec #1089, vault decision 0096), the cutover (ADR 0023): the release this one replaced has stopped serving, so
-- the send of a Conversation answers no model any more. The new app names none and runs on the Agent's model; the previous
-- release, the only reader of the two fields, is gone. Nothing is dropped and no row is changed: the four columns and the
-- two functions that set and refuse a Conversation's model stay for their removal spec (ADR 0036 item 6).

-- A cutover never lands in the transaction that applied its first step. An installer from before ADR 0023 applies every
-- migration in one transaction before it starts anything: it fails here, the whole transaction rolls back, and the
-- release it runs keeps serving on the schema it was built for.
do $$ begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  if exists(select 1 from gtmworks_install.schema_migrations m where m.name='20270512000000_conversation_agent_model.sql' and m.xmin=pg_current_xact_id()::xid) then
   raise exception 'This update is finished by the installer it downloaded: run sh scripts/install.sh update again. The database and the running release were not changed.';
  end if;
 end if;
end $$;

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
  -- Writing in an archived Conversation brings it back, logged as the person's.
  update public.conversations set hermes_session_id=coalesce(hermes_session_id,'gtmworks-'||gen_random_uuid()::text),
   last_message_at=greatest(last_message_at,now()),archived_at=null,archived_by=null
   where id=conversation returning hermes_session_id into held;
  if existing.archived_at is not null then perform public.log_conversation_archive(conversation,false,auth.uid()); end if;
 end if;
 return jsonb_build_object('state','engine','agent',agent,'session',held,
  'note',(select n.note from public.member_notes n where n.company_id=c and n.person_id=auth.uid()),
  'owner',public.may_use_lead_tools(c,agent,auth.uid()))
  || case when existing.lead_opening then jsonb_build_object('opening',jsonb_build_object(
   'owner',(select split_part(p.name,' ',1) from public.people p where p.id=auth.uid()),
   'language',(select p.language from public.people p where p.id=auth.uid()),
   'lead',chosen.name,'company',(select o.name from public.companies o where o.id=c))) else '{}'::jsonb end;
end $$;

comment on function public.start_engine_conversation(uuid,uuid,uuid,text) is
 'A send of a Conversation: its session, Agent, note and opening (#1095: no model).';
