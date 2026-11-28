-- #883 (spec #864, ADR 0033 item 1): the old Conversation record is switched off. Every Conversation is its Agent's
-- Engine session, a new one and one the old record held alike: a send starts a Run on the row's session, and a row with
-- no session yet is given one. Nothing of the old record is read for it any more: its stored messages and files, its
-- queued turns, its Run notes, reservations, resets and ends.
--
-- No table is dropped and no row is deleted, moved or changed: the old record stays as it is until Omar removes it in the
-- removals spec (ADR 0033 item 9).
--
-- Staged (ADR 0023). This first step only adds: the send's check and the main Agent's first Conversation under names of
-- their own, which this release calls (lib/conversation-start.mjs, lib/lead-opening.mjs). The previous release keeps
-- calling open_engine_conversation and open_first_conversation, which keep their meaning (a Conversation the old record
-- holds goes on there) until the cutover (20270430000001) points them at these and switches the rest off.

-- 20270429000000's check of a send (open_engine_conversation), with no Company switch and no fallback to the old record: the answer is always the
-- Engine's. A row that has no session (a Conversation the old record held before any Run of it closed, the Owner's empty
-- first Conversation) is given one here, chosen by the database as for a new one. A message addressed to a Member has no
-- place in an Engine session: it is refused, and the words stay in the box.
create function public.start_engine_conversation(c uuid, conversation uuid, agent uuid, message text) returns jsonb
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
  'model',existing.model,'model_before',existing.model_before)
  || case when existing.lead_opening then jsonb_build_object('opening',jsonb_build_object(
   'owner',(select split_part(p.name,' ',1) from public.people p where p.id=auth.uid()),
   'language',(select p.language from public.people p where p.id=auth.uid()),
   'lead',chosen.name,'company',(select o.name from public.companies o where o.id=c))) else '{}'::jsonb end;
end $$;

-- 20270429000000's first Conversation (open_first_conversation), on the Engine in every Company. A Company is written in once any of its
-- Conversations has a session: a Run started on it, here or on the old record, whose closed Runs kept the session too.
-- The main Agent opens it once, ever: until anyone writes, the Owner's visit goes back to the one it opened. An Owner's
-- Conversation with it that has no session yet is the one it marks, whatever the old record holds of it.
create function public.open_lead_conversation(c uuid, person uuid, conversation uuid, body text) returns uuid
language plpgsql security definer set search_path='' as $$
declare lead public.hermes_agents; target uuid; written boolean;
begin
 perform 1 from public.companies where id=c for update;
 if not found then return null; end if;
 written := exists(select 1 from public.conversations v where v.company_id=c and v.hermes_session_id is not null);
 select v.id into target from public.conversations v where v.company_id=c and v.lead_opening and v.person_id=person;
 if found then return case when not written then target end; end if;
 if written or exists(select 1 from public.conversations v where v.company_id=c and v.lead_opening) then return null; end if;
 if not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.role='owner' and m.removed_at is null) then return null; end if;
 select * into lead from public.hermes_agents a where a.company_id=c and a.is_default;
 if not found then return null; end if;
 -- The Owner's empty Conversation with it (first run makes one), else a new one under the given id.
 select v.id into target from public.conversations v where v.company_id=c and v.person_id=person and v.agent_id=lead.id
  and v.hermes_session_id is null
  order by v.id=conversation desc,v.created_at,v.id limit 1;
 if target is null then
  target:=conversation;
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values(target,c,person,lead.id,lead.name);
 end if;
 update public.conversations set lead_opening=true where id=target;
 return target;
end $$;

revoke all on function public.start_engine_conversation(uuid,uuid,uuid,text) from public;
grant all on function public.start_engine_conversation(uuid,uuid,uuid,text) to authenticated;
revoke all on function public.open_lead_conversation(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.open_lead_conversation(uuid,uuid,uuid,text) to service_role;
