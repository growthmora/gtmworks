-- #1092 (spec #1089), the cutover (ADR 0023): an Agent's face and an Agent's work are worked out only from what exists
-- today. The one state read of #699 and its read of work stop reading Channels, the old board, the requests, Handovers,
-- notes, the rule record and the copies of Routine runs; what a person sees of a face is unchanged on every case that
-- still exists.
--
-- These reads change here and not in the first step (20270514000000_agent_face_from_what_exists.sql) because
-- 20270430000001_conversation_record_off_cutover.sql writes both functions and belongs to the same cutover stage: this
-- file is later, so its definitions are the ones an install ends with.
--
-- agent_work keeps one fact of work: the Run a Conversation's row holds until its end is seen (#882), which is the only
-- Run gtmworks records. Nothing in gtmworks records how one ended, so a stored failure (a Channel's Run, a Card's note,
-- a Handover's leg) is no failure and the failure columns answer null. The Routines a profile runs now are the web
-- server's held read (lib/running-routines.mjs, #1035), merged over this answer by lib/agent-face-states.ts.
--
-- agent_face_states keeps one wait that names an Agent: the Agent's wait for its keys (agent_key_waits), the one kind of
-- "Waiting on you" left that a face can place (#1093). A Channel's question, a request, a rule suggestion and the old
-- board's approval are rows of switched-off features, and an item of a Chat's stored card waits on nobody (spec #921,
-- #1054): the list and the count leave them out (lib/approval-queue.ts), so the face does too.
--
-- Both keep their signatures, their columns and their grants, so the previous release runs against this schema unchanged
-- (ADR 0023): it never draws a failure it cannot open, and it now never draws one at all. see_agent_failure keeps its
-- contract too, and clears nothing: no failure is kept to clear. Nothing is dropped.

-- A cutover never lands in the transaction that applied its first step. An installer from before ADR 0023 applies every
-- migration in one transaction before it starts anything: it fails here, the whole transaction rolls back, and the
-- release it runs keeps serving on the schema it was built for.
do $$ begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  if exists(select 1 from gtmworks_install.schema_migrations m where m.name='20270514000000_agent_face_from_what_exists.sql' and m.xmin=pg_current_xact_id()::xid) then
   raise exception 'This update is finished by the installer it downloaded: run sh scripts/install.sh update again. The database and the running release were not changed.';
  end if;
 end if;
end $$;

create or replace function public.agent_work(c uuid)
returns table(agent uuid, working boolean, failed_at timestamptz, failed_conversation uuid, failed_channel uuid, failed_card bigint,
 last_work_at timestamptz, created_at timestamptz, woken_at timestamptz)
language plpgsql stable security definer set search_path='' set plan_cache_mode=force_generic_plan as $$
#variable_conflict use_column
declare reader uuid := auth.uid();
begin
 if reader is null or not public.is_member(c) then return; end if;
 return query
 with seen_agents as (
  select h.id, h.created_at from public.hermes_agents h where h.company_id=c and public.can_see_agent(c, h.id)
 ),
 -- A Conversation's row holds the Run it works on until that Run's end is seen, and its last message is when that work
 -- began (#882). It is the only work gtmworks keeps, and it keeps no end.
 work as (
  select cv.agent_id, max(case when isfinite(cv.last_message_at) then cv.last_message_at end) began
  from public.conversations cv join seen_agents a on a.id=cv.agent_id
  where cv.company_id=c and cardinality(cv.open_runs)>0
  group by cv.agent_id
 )
 select a.id, w.agent_id is not null, null::timestamptz, null::uuid, null::uuid, null::bigint, w.began, a.created_at, k.woken_at
 from seen_agents a
 left join work w on w.agent_id=a.id
 left join public.agent_reader_marks k on k.person_id=reader and k.agent_id=a.id;
end $$;

create or replace function public.agent_face_states(c uuid)
returns table(agent uuid, state text, working boolean, waiting boolean, failed_at timestamptz, failed_conversation uuid,
 failed_channel uuid, failed_card bigint, last_work_at timestamptz, created_at timestamptz, woken_at timestamptz)
language plpgsql stable set search_path='' set plan_cache_mode=force_generic_plan as $$
#variable_conflict use_column
declare asking uuid[];
begin
 -- The Agents something of which waits on the reader, read once: an Agent waiting for the keys a Company's held Provider
 -- key has not given its own profile yet, which the Owner is told and nobody else is (agent_key_waits_shown).
 asking := case when public.agent_key_waits_shown(c)
  then array(select k.agent_id from public.agent_key_waits k where k.company_id=c) else '{}'::uuid[] end;
 return query
 select a.agent,
  case when s.waiting then 'waiting' when a.working then 'working' when a.failed_at is not null then 'stuck'
   when coalesce(a.created_at, '-infinity') < now() - interval '7 days'
    and coalesce(greatest(a.last_work_at, a.woken_at), '-infinity') < now() - interval '7 days' then 'asleep'
   else 'idle' end,
  a.working, s.waiting, a.failed_at, a.failed_conversation, a.failed_channel, a.failed_card,
  a.last_work_at, a.created_at, a.woken_at
 from public.agent_work(c) a
 cross join lateral (select a.agent = any(asking) waiting) s;
end $$;

comment on function public.agent_work(uuid) is
 'An Agent''s work for the reader: the Run a Conversation''s row holds, when it began, and the reader''s own mark. gtmworks keeps no end of a Run, so no failure is named since #1092.';
comment on function public.agent_face_states(uuid) is
 'An Agent''s one state for the reader, from what exists today: waiting on its keys, working on a Conversation''s Run, stuck, asleep or idle (#1092).';
