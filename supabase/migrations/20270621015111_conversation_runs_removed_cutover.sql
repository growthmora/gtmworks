-- #1511 (ADR 0046 item 7), the cutover (ADR 0023): a private Conversation's Turns run on the Engine's socket for every
-- Company (20270621015110_every_company_on_the_socket.sql), so the switch goes, and with it what a Conversation's Run
-- kept on its row: the Runs it held open (open_runs) and the one whose end its person had not seen (unseen_run), the
-- server's hold of a started Run, the live read's and the worker's letting go of an ended one, and the worker's list of
-- held Runs. A Turn is held by the socket holder in gtmworks's server process (lib/engine/turns.mjs), never on the row.
-- A Card's Run, a Routine's Run and a Team chat turn keep everything of theirs.
--
-- What read a Conversation's open Runs reads what is left: an Agent's work (agent_work) counts no Conversation Run, and
-- the server adds the Turns it holds (lib/agent-face-states.ts), as it already did for the test Company. The Agent's details read its open Turn from the holder (agent_open_run goes), as archiving does
-- (conversation_archive_stops and conversation_work_stops go). An Agent's profile is not moved while a Conversation of it
-- had a message in the last five minutes, as before. Branching and importing no longer ask the switch.

-- A cutover never lands in the transaction that applied its first step. An installer from before ADR 0023 applies every
-- migration in one transaction before it starts anything: it fails here, the whole transaction rolls back, and the
-- release it runs keeps serving on the schema it was built for.
do $$ begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  if exists(select 1 from gtmworks_install.schema_migrations m where m.name='20270621015110_every_company_on_the_socket.sql' and m.xmin=pg_current_xact_id()::xid) then
   raise exception 'This update is finished by the installer it downloaded: run sh scripts/install.sh update again. The database and the running release were not changed.';
  end if;
 end if;
end $$;

drop function public.hold_conversation_run(uuid,uuid,text);
drop function public.let_go_conversation_run(uuid,text,boolean);
drop function public.held_conversation_runs();
drop function public.end_conversation_run(uuid,text);
drop function public.agent_open_run(uuid,uuid);
drop function public.conversation_archive_stops(uuid,uuid[]);
drop function public.conversation_work_stops(uuid);

create or replace function public.agent_move_blocked(agent uuid) returns boolean
 language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.conversations cv where cv.agent_id=agent and cv.last_message_at>now()-interval '5 minutes')
  or exists(select 1 from public.channel_runs r where r.agent_id=agent and r.outcome is null)
  or exists(select 1 from public.note_runs r where r.agent_id=agent and r.outcome is null)
  or exists(select 1 from public.agent_handovers h where h.state not in ('done','failed')
   and ((h.to_agent=agent and (h.state in ('target','answering') or h.state='waiting' and h.target_attempts>0 or h.state='handing' and h.answer_attempts>0))
    or (h.from_agent=agent and (h.state='follow_up' or h.state='returning' and h.return_attempts>0))));
$$;

create or replace function public.move_company_profile(c uuid) returns integer
 language plpgsql security definer set search_path='' as $_$
declare first_owner uuid; movers uuid[]; agent uuid; moved integer:=0;
begin
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 if not public.company_profile_ready(c) then return 0; end if;
 select m.person_id into first_owner from public.members m where m.company_id=c and m.role='owner' and m.removed_at is null order by m.person_id limit 1;
 if first_owner is null then return 0; end if;
 movers:=array(select a.id from public.hermes_agents a where a.company_id=c and a.profile<>public.company_engine_profile(c) and a.profile !~ '^ag-[0-9a-f]{32}$');
 if exists(select 1 from public.conversations cv where cv.company_id=c and cv.agent_id=any(movers) and cv.last_message_at>now()-interval '5 minutes')
  or exists(select 1 from public.channel_runs r where r.agent_id=any(movers) and r.outcome is null)
  or exists(select 1 from public.note_runs r where r.agent_id=any(movers) and r.outcome is null)
  or exists(select 1 from public.agent_handovers h where h.state not in ('done','failed')
   and ((h.to_agent=any(movers) and (h.state in ('target','answering') or h.state='waiting' and h.target_attempts>0 or h.state='handing' and h.answer_attempts>0))
    or (h.from_agent=any(movers) and (h.state='follow_up' or h.state='returning' and h.return_attempts>0)))) then
  return 0;
 end if;
 for agent in update public.hermes_agents set profile=public.company_engine_profile(c),connection_id=gen_random_uuid() where id=any(movers) returning id loop
  perform public.log_agent_event(c,first_owner,null,agent,'MOVE_COMPANY_PROFILE','{}');
  moved:=moved+1;
 end loop;
 return moved;
end $_$;

create or replace function public.agent_work(c uuid) returns table(agent uuid, working boolean, failed_at timestamp with time zone, failed_conversation uuid, failed_channel uuid, failed_card bigint, last_work_at timestamp with time zone, created_at timestamp with time zone, woken_at timestamp with time zone)
 language plpgsql stable security definer set search_path='' set plan_cache_mode='force_generic_plan' as $$
#variable_conflict use_column
declare reader uuid := auth.uid();
begin
 if reader is null or not public.is_member(c) then return; end if;
 return query
 -- A Conversation's Turn is held by gtmworks's server (lib/agent-face-states.ts adds it), never on its row, so no work
 -- is read here: no Agent is working and none began work, as for every Agent with no open Run before.
 select h.id, false, null::timestamptz, null::uuid, null::uuid, null::bigint, null::timestamptz, h.created_at, k.woken_at
 from public.hermes_agents h
 left join public.agent_reader_marks k on k.person_id=reader and k.agent_id=h.id
 where h.company_id=c and public.can_see_agent(c, h.id);
end $$;
comment on function public.agent_work(uuid) is 'An Agent''s work for the reader: when it was made and the reader''s own mark. A Conversation''s Turn is the server''s to add (#1511); gtmworks keeps no end of a Run, so no failure is named since #1092.';
comment on function public.agent_face_states(uuid) is 'An Agent''s one state for the reader, from what exists today: waiting on its keys, stuck, asleep or idle (#1092); working is the server''s to add from the Turns and Routines it holds (#1511).';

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
 if exists(select 1 from public.conversations v where v.hermes_session_id=session and v.id<>conversation) then return false; end if;
 insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,last_message_at)
  values(conversation,c,person,o.agent_id,o.agent_name,session,now())
  on conflict (id) do nothing;
 return exists(select 1 from public.conversations v where v.id=conversation and v.person_id=person and v.company_id=c and v.agent_id=o.agent_id and v.hermes_session_id=session);
end $$;

create or replace function public.import_engine_conversation(c uuid, person uuid, conversation uuid, agent uuid, session text) returns uuid
 language plpgsql security definer set search_path='' as $$
declare chosen public.hermes_agents; held public.conversations;
begin
 if person is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null and m.role<>'viewer') then
  raise exception 'conversationNotAllowed' using errcode='42501'; end if;
 if conversation is null or session is null or session !~ '^[A-Za-z0-9_.:-]{1,200}$' then raise exception 'conversationFailed' using errcode='22023'; end if;
 select * into chosen from public.hermes_agents where id=agent and company_id=c;
 if not found or not public.agent_visible_to(c,person,agent) then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 perform pg_advisory_xact_lock(hashtextextended('conversation_import:'||c::text||':'||session,0));
 select * into held from public.conversations where company_id=c and hermes_session_id=session order by created_at limit 1;
 if found then
  if held.person_id is distinct from person then raise exception 'conversationImportTaken' using errcode='23505'; end if;
  if held.agent_id is distinct from agent then raise exception 'conversationImportElsewhere' using errcode='23505'; end if;
  return held.id;
 end if;
 insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,last_message_at)
  values(conversation,c,person,agent,chosen.name,session,now())
  on conflict (id) do nothing;
 if not found then raise exception 'conversationNotFound' using errcode='P0002'; end if;
 return conversation;
end $$;

alter table public.conversations drop column open_runs, drop column unseen_run;
alter table public.companies drop column conversation_socket;
