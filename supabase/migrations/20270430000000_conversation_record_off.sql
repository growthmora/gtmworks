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

-- Who allowed an Agent's command for good from a Conversation (#166): the person's choice is about a person, so gtmworks
-- keeps it (ADR 0033), while the allowed entry itself is the Engine's. The old record kept it on the Run's card; a
-- Conversation's request to act is the Engine Run's own now (#878), so the server writes it here once the Engine took
-- the choice (lib/conversation-steer.ts). Read through agent_permission_grants only.
create table public.agent_permission_allowed(
 id bigint generated always as identity primary key,
 company_id uuid not null references public.companies(id) on delete cascade,
 agent_id uuid not null references public.hermes_agents(id) on delete cascade,
 entry text not null check (length(entry) between 1 and 1000),
 allowed_by uuid not null references public.people(id) on delete cascade,
 allowed_at timestamptz not null default now()
);
create index agent_permission_allowed_agent on public.agent_permission_allowed(agent_id,entry,allowed_at desc);
alter table public.agent_permission_allowed enable row level security;
revoke all on public.agent_permission_allowed from public,anon,authenticated;

-- The signed-in person allowed these entries for good on the Run of their own Conversation: only an active Member whose
-- Role may send "Always allow" (permission_choices), for that Conversation's Agent. Answers how many were kept.
create function public.record_permission_allowed(c uuid, conversation uuid, entries text[]) returns integer
language plpgsql security definer set search_path='' as $$
declare chat public.conversations; kept integer;
begin
 select * into chat from public.conversations v where v.id=conversation and v.company_id=c and v.person_id=auth.uid() and v.agent_id is not null;
 if not found or not public.is_member(c) or not ('always'=any(public.permission_choices(c))) then return 0; end if;
 if entries is null or cardinality(entries)>20 then return 0; end if;
 insert into public.agent_permission_allowed(company_id,agent_id,entry,allowed_by)
  select c,chat.agent_id,e,auth.uid() from unnest(entries) e where length(e) between 1 and 1000;
 get diagnostics kept=row_count;
 return kept;
end $$;
revoke all on function public.record_permission_allowed(uuid,uuid,text[]) from public,anon;
grant execute on function public.record_permission_allowed(uuid,uuid,text[]) to authenticated;

-- 20270416's standing permissions of an Agent with who allowed each, which now also reads those allowed from a
-- Conversation on the Engine. The old record's cards and the channels' requests are read as before.
create or replace function public.agent_permission_grants(c uuid, agent uuid) RETURNS TABLE(entry text, allowed_by text, allowed_at timestamp with time zone)
language sql stable security definer set search_path='' as $$
 select distinct on (g.entry) g.entry,p.name,g.at from (
  select a entry,r.decided_by who,r.decided_at at from public.reply_cards r join public.conversations v on v.id=r.conversation_id and v.company_id=r.company_id
   cross join unnest(r.allows) a
   where r.company_id=c and v.agent_id=agent and r.kind='permission' and r.state='decided' and r.content->>'choice'='always'
  union all
  select a,q.decided_by,q.decided_at from public.channel_permissions q join public.channel_runs u on u.message_id=q.message_id and u.run_id=q.run_id
   cross join unnest(q.allows) a
   where q.company_id=c and u.agent_id=agent and q.state='decided' and q.content->>'choice'='always'
  union all
  select w.entry,w.allowed_by,w.allowed_at from public.agent_permission_allowed w where w.company_id=c and w.agent_id=agent
 ) g join public.people p on p.id=g.who
 where not exists(select 1 from public.agent_permission_revoked x where x.agent_id=agent and x.company_id=c and x.entry=g.entry and x.revoked_at>=g.at)
  and public.is_member(c) and public.can_see_agent(c,agent) and exists(select 1 from public.hermes_agents h where h.id=agent and h.company_id=c)
 order by g.entry,g.at desc;
$$;
