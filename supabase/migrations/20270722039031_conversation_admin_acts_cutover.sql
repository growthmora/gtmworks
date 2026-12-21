-- #3903: the previous release's queue, reservation, archive-log, branch and start functions keep their place behind the
-- owner-or-Administrator gate. Earlier staged removals make them in cutovers applied after every other migration on an
-- install, so this release's cutover remakes them after those on an install and in the order names sort.

create or replace function public.log_conversations_archived(c uuid, chats uuid[], archived boolean) RETURNS SETOF uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v uuid;
begin
 if auth.uid() is null or not public.is_member(c) then raise exception 'conversationArchiveNotAllowed' using errcode='42501'; end if;
 for v in select o.id from public.conversations o where o.company_id=c and o.id=any(chats) and public.conversation_can_act(c,o.id) order by o.id loop
  perform public.log_conversation_archive(v,archived,auth.uid());
  return next v;
 end loop;
end $$;

create or replace function public.branch_conversation(c uuid, person uuid, original uuid, conversation uuid, session text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare o public.conversations;
begin
 if person is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null and m.role<>'viewer')
  then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if conversation is null or session is null or session !~ '^[A-Za-z0-9_.:-]{1,200}$' then raise exception 'conversationNotFound' using errcode='22023'; end if;
 select * into o from public.conversations where id=original;
 if not found or not public.conversation_can_act(c,original,person) or o.company_id<>c or o.agent_id is null or not public.agent_visible_to(c,person,o.agent_id) then
  raise exception 'conversationNotFound' using errcode='P0002'; end if;
 if exists(select 1 from public.conversations v where v.hermes_session_id=session and v.id<>conversation) then return false; end if;
 insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,last_message_at)
  values(conversation,c,person,o.agent_id,o.agent_name,session,now())
  on conflict (id) do nothing;
 return exists(select 1 from public.conversations v where v.id=conversation and v.person_id=person and v.company_id=c and v.agent_id=o.agent_id and v.hermes_session_id=session);
end $_$;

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
  if not public.conversation_can_act(c,conversation) or existing.company_id<>c or existing.agent_id is null then raise exception 'conversationNotFound' using errcode='P0002'; end if;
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

create or replace function public.reserve_conversation_run(conversation uuid, c uuid, agent uuid, message_key uuid, message text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare existing public.conversations; held public.conversation_run_reservations; target text; token uuid; refusal text;
begin
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if message is null or length(message) not between 0 and 200000 then raise exception 'conversationNotFound' using errcode='22023'; end if;
 select * into existing from public.conversations where id=conversation;
 if found and (not public.conversation_can_act(c,conversation) or existing.company_id<>c or existing.agent_id is distinct from agent) then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 if not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c) then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 select * into held from public.conversation_run_reservations r where r.conversation_id=conversation and r.send_key=message_key;
 if found and (held.person_id<>auth.uid() or held.company_id<>c or held.agent_id is distinct from agent) then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 -- A retry keeps the profile it first reserved, so it never starts a run on another profile; an abandoned one is
 -- reserved again on the Agent's profile of now. Either way the checks below run before it is returned.
 if found and held.abandoned_at is null then target:=held.profile; token:=held.connection_id;
 else select a.profile,a.connection_id into target,token from public.hermes_agents a where a.id=agent and a.company_id=c;
 end if;
 if target is null then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 if target ~ '^co-[0-9a-f]{32}$' then
  if target<>public.company_engine_profile(c) then raise exception 'hermesProfileNotShared' using errcode='42501'; end if;
  if not public.company_profile_ready(c) then raise exception 'agentToolsPending' using errcode='55000'; end if;
 end if;
 refusal:=public.agent_profile_refusal(target,c,agent);
 if refusal='hermesProfileNotShared' then raise exception 'hermesProfileNotShared' using errcode='42501'; end if;
 if refusal='agentToolsPending' then raise exception 'agentToolsPending' using errcode='55000'; end if;
 insert into public.conversation_run_reservations(conversation_id,send_key,company_id,connection_id,person_id,agent_id,message,profile)
  values(conversation,message_key,c,token,auth.uid(),agent,message,target)
  on conflict (conversation_id,send_key) do update set connection_id=excluded.connection_id,profile=excluded.profile,message=excluded.message,created_at=now(),abandoned_at=null,
   start_attempts=0,start_unknown_at=null
   where public.conversation_run_reservations.abandoned_at is not null;
 return token;
end $_$;

create or replace function public.reserve_conversation_turn(conversation uuid, c uuid, agent uuid, message_key uuid, message text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare existing public.conversations; chosen public.hermes_agents; queued public.conversation_queued_turns; noted public.conversation_notes; addressee record; writer text; pinned uuid;
begin
 if not public.conversation_can_write(c) then raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if message is null or length(message) not between 0 and 200000 or message_key is null then raise exception 'conversationNotFound' using errcode='22023'; end if;
 -- Lock order: this Conversation's turns first, then the agents lock reserve_conversation_run takes.
 perform pg_advisory_xact_lock(hashtextextended('conversation_turn:'||conversation::text,0));
 select * into existing from public.conversations where id=conversation;
 if found and (not public.conversation_can_act(c,conversation) or existing.company_id<>c or existing.agent_id is distinct from agent) then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 select * into chosen from public.hermes_agents where id=agent and company_id=c;
 if not found then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 -- A send key already answered keeps its answer, before anything is resolved again.
 select * into noted from public.conversation_notes n where n.conversation_id=conversation and n.send_key=message_key;
 if found then
  if noted.person_id<>auth.uid() then raise exception 'conversationNotFound' using errcode='P0002'; end if;
  return jsonb_build_object('state','note');
 end if;
 select * into queued from public.conversation_queued_turns q where q.conversation_id=conversation and q.send_key=message_key;
 if found then
  if queued.person_id<>auth.uid() then raise exception 'conversationNotFound' using errcode='P0002'; end if;
  return jsonb_build_object('state',case when queued.failed_at is not null then 'failed' else 'queued' end);
 end if;
 -- A send key already claimed as a question's answer (#138: a send whose first try found no question, retried once one
 -- had opened) is that answer: it neither queues nor starts a Run, so the message reaches the Agent once.
 if exists(select 1 from public.reply_cards r where r.conversation_id=conversation and r.kind='question' and r.answer_key=message_key) then
  return jsonb_build_object('state','answered');
 end if;
 select name into writer from public.people where id=auth.uid();
 -- A key already reserved for a run is a retry of that run, never a note.
 if not exists(select 1 from public.conversation_run_reservations r where r.conversation_id=conversation and r.send_key=message_key) then
  select * into addressee from public.conversation_addressee(c,message);
  if addressee.person is not null then
   insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values(conversation,c,auth.uid(),agent,chosen.name) on conflict (id) do nothing;
   insert into public.conversation_notes(company_id,conversation_id,person_id,author_name,addressed_to,addressed_name,body,send_key)
    values(c,conversation,auth.uid(),coalesce(writer,''),addressee.person,addressee.name,message,message_key) on conflict (conversation_id,send_key) do nothing;
   return jsonb_build_object('state','note');
  end if;
 end if;
 if public.conversation_busy(conversation,message_key) then
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values(conversation,c,auth.uid(),agent,chosen.name) on conflict (id) do nothing;
  insert into public.conversation_queued_turns(conversation_id,send_key,company_id,person_id,agent_id,message) values(conversation,message_key,c,auth.uid(),agent,message);
  return jsonb_build_object('state','queued');
 end if;
 pinned:=public.reserve_conversation_run(conversation,c,agent,message_key,message);
 -- The profile the reservation pinned travels beside its token, as 20270213000000_one_hermes.sql left this answer.
 return jsonb_build_object('state','reserved','connection',pinned,'profile',(select r.profile from public.conversation_run_reservations r where r.conversation_id=conversation and r.send_key=message_key),'note',public.pinned_run_note(conversation,message_key,c,auth.uid()));
end $$;
