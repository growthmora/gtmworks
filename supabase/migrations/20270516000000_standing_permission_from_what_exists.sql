-- #1094 (spec #1089): a standing permission's grant and revoke read what the present path writes, and a Conversation's
-- archive reaches only what exists. Since #1059 an "Always allow" is answered through the Run's own route on the Engine
-- (lib/conversation-steer.ts), and the person who allowed each entry is recorded once the Engine took it
-- (record_permission_allowed, agent_permission_allowed). The old reply cards, and the requests of Channels, are read by
-- none of these functions any more. The guard records of a revoke (ADR 0036, note of 2026-11-29) keep their work: the
-- hold still lets one revoke of an Agent run at a time, and each entry a revoke took out still names no one older than it.
--
-- Nothing is dropped: every table, column, function and grant stays. The functions keep their signatures and their
-- callers, so the previous release runs against this schema unchanged (ADR 0023).

-- Who allowed an entry before the present path recorded it (#166, before #1059) was kept only on the old reply cards
-- and the Channels' requests. It is copied once into the present record, so every grant made then still names its
-- person and its time; a later revoke still names no one older than it (agent_permission_revoked).
insert into public.agent_permission_allowed(company_id,agent_id,entry,allowed_by,allowed_at)
select g.company_id,g.agent_id,g.entry,g.who,g.at from (
 select r.company_id,v.agent_id,a entry,r.decided_by who,r.decided_at at from public.reply_cards r
  join public.conversations v on v.id=r.conversation_id and v.company_id=r.company_id
  cross join unnest(r.allows) a
  where r.kind='permission' and r.state='decided' and r.content->>'choice'='always'
 union all
 select q.company_id,u.agent_id,a,q.decided_by,q.decided_at from public.channel_permissions q
  join public.channel_runs u on u.message_id=q.message_id and u.run_id=q.run_id
  cross join unnest(q.allows) a
  where q.state='decided' and q.content->>'choice'='always'
) g
where g.agent_id is not null and g.who is not null and g.at is not null and length(g.entry) between 1 and 1000
 and exists(select 1 from public.hermes_agents h where h.id=g.agent_id and h.company_id=g.company_id)
 and exists(select 1 from public.people p where p.id=g.who)
 and not exists(select 1 from public.agent_permission_allowed w where w.agent_id=g.agent_id and w.company_id=g.company_id and w.entry=g.entry and w.allowed_at=g.at);

-- Who allowed each of the Agent's entries, and when: the present path's record, less any entry a later revoke took out.
create or replace function public.agent_permission_grants(c uuid, agent uuid)
returns table(entry text, allowed_by text, allowed_at timestamptz)
language sql stable security definer set search_path='' as $$
 select distinct on (w.entry) w.entry,p.name,w.allowed_at
 from public.agent_permission_allowed w join public.people p on p.id=w.allowed_by
 where w.company_id=c and w.agent_id=agent
  and not exists(select 1 from public.agent_permission_revoked x where x.agent_id=agent and x.company_id=c and x.entry=w.entry and x.revoked_at>=w.allowed_at)
  and public.is_member(c) and public.can_see_agent(c,agent) and exists(select 1 from public.hermes_agents h where h.id=agent and h.company_id=c)
 order by w.entry,w.allowed_at desc;
$$;

-- What the Engine took of an Always allow just now, which a revoke writes back with the list: each entry recorded in the
-- last five minutes, never one a revoke has taken out since.
create or replace function public.agent_permission_inflight(c uuid, agent uuid)
returns setof text
language plpgsql stable security definer set search_path='' as $$
begin
 perform public.check_permission_revoke(c,agent);
 return query select distinct w.entry from public.agent_permission_allowed w
  where w.company_id=c and w.agent_id=agent and w.allowed_at>now()-interval '5 minutes'
   and not exists(select 1 from public.agent_permission_revoked x where x.agent_id=agent and x.company_id=c and x.entry=w.entry and x.revoked_at>=w.allowed_at);
end $$;

-- An Always allow being delivered, which a revoke waits for. The present path hands it to the Engine from the server
-- that took the answer and keeps no delivery in the database, so there is none to wait for; only who may revoke is
-- asked (#1094). Holding an Always allow back while a revoke runs, on this path, is #1125.
create or replace function public.agent_permission_sending(c uuid, agent uuid)
returns table(entry text, handed boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 perform public.check_permission_revoke(c,agent);
end $$;

-- What archiving a Conversation would stop: the Runs its row holds open. The server stops each on its Agent's profile
-- (lib/conversation-session-marks.ts); the Handovers of the old Conversation record are no one's work any more.
create or replace function public.conversation_work_stops(conversation uuid)
returns table(kind text, agent_id uuid, agent_name text)
language sql stable set search_path='' as $$
 select 'run'::text, v.agent_id, v.agent_name from public.conversations v
 where v.id=conversation and cardinality(v.open_runs)>0;
$$;

-- An archive or restore is logged with the Conversation's Agent's name for its title: its own title is its Engine
-- session's (#881), and the old record's messages it was once read from are written by nothing (#883).
create or replace function public.log_conversation_archive(v uuid, archived boolean, actor uuid)
returns void
language plpgsql security definer set search_path='' as $$
declare talk public.conversations; logged bigint; writer text;
begin
 select * into talk from public.conversations x where x.id=v;
 insert into public.conversation_archives(company_id,conversation_id,actor_id,action)
  values(talk.company_id,v,actor,case when archived then 'archived' else 'restored' end) returning id into logged;
 select p.name into writer from public.people p where p.id=actor;
 perform public.log_chat_event(v,actor,'person',coalesce(writer,''),case when archived then 'conversation_archived' else 'conversation_restored' end,
  jsonb_build_object('title',talk.agent_name),actor,'conversation_archives',logged,now());
end $$;

-- Archiving marks the row and logs the person's act. What the old Conversation record kept of its work (queued turns,
-- reservations, reply cards, Handovers) is written by nothing since #883, so archiving no longer reaches it; the open
-- Runs are stopped on the Engine by the server (lib/conversation-session-marks.ts).
create or replace function public.archive_conversations(c uuid, chats uuid[])
returns setof uuid
language plpgsql security definer set search_path='' as $$
declare v uuid;
begin
 if auth.uid() is null or not public.is_member(c) then raise exception 'conversationArchiveNotAllowed' using errcode='42501'; end if;
 for v in select o.id from public.own_conversations(c) o where o.id=any(chats) and o.archived_at is null order by o.id loop
  perform 1 from public.conversations x where x.id=v and x.archived_at is null for update;
  if not found then continue; end if;
  update public.conversations x set archived_at=now(), archived_by=auth.uid() where x.id=v;
  perform public.log_conversation_archive(v,true,auth.uid());
  return next v;
 end loop;
end $$;

create or replace function public.log_conversations_archived(c uuid, chats uuid[], archived boolean)
returns setof uuid
language plpgsql security definer set search_path='' as $$
declare v uuid;
begin
 if auth.uid() is null or not public.is_member(c) then raise exception 'conversationArchiveNotAllowed' using errcode='42501'; end if;
 for v in select o.id from public.own_conversations(c) o where o.id=any(chats) order by o.id loop
  perform 1 from public.conversations x where x.id=v for update;
  update public.conversations x set archived_at=null, archived_by=null, session_archived=null where x.id=v;
  perform public.log_conversation_archive(v,archived,auth.uid());
  return next v;
 end loop;
end $$;

-- A Member's row: an Owner's is changed by an Owner only, and a person changes nothing of their own but their leaving.
-- The whole row is compared, so the guard names none of the switched-off Grants and still covers them while they stay.
create or replace function public.guard_member()
returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op = 'DELETE' then raise exception 'members must be removed by updating removed_at'; end if;
 if tg_op = 'UPDATE' and (new.company_id <> old.company_id or new.person_id <> old.person_id) then raise exception 'membership identity cannot change'; end if;
 if auth.uid() is not null then
  -- A signed-in person's write (the request's role), however it reaches the row: the database's own maintenance is not
  -- a person changing a Member.
  if tg_op = 'UPDATE' and current_setting('role', true) = 'authenticated' and old.removed_at is null and not public.is_company_owner(old.company_id) then
   if old.role = 'owner' and to_jsonb(new) is distinct from to_jsonb(old) then
    raise exception 'ownerChangedByOwnerOnly' using errcode = '42501';
   end if;
   if old.person_id = auth.uid() and to_jsonb(new) - 'removed_at' is distinct from to_jsonb(old) - 'removed_at' then
    raise exception 'ownGrantsUnchangeable' using errcode = '42501';
   end if;
  end if;
  if new.role = 'owner' and (tg_op = 'INSERT' or old.role <> 'owner' or old.removed_at is not null) and not public.can_assign_owner(new.company_id) and not exists(select 1 from public.member_invitations where company_id=new.company_id and role='owner' and claimed_at is null and ended_at is null and lower(email)=lower((select email from auth.users where id=auth.uid()))) then raise exception 'only an owner can assign owner'; end if;
  if tg_op <> 'INSERT' and old.role = 'owner' and old.removed_at is null and (new.role <> 'owner' or new.removed_at is not null) then
   perform pg_advisory_xact_lock(hashtextextended(old.company_id::text,0));
   if (select count(*) from public.members where company_id=old.company_id and role='owner' and removed_at is null) <= 1 then raise exception 'last owner cannot be removed or demoted'; end if;
  end if;
 end if;
 return new;
end $$;
