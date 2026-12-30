begin;
create extension if not exists pgtap with schema extensions;
select plan(4);
-- The old board's part of this test left with its tables (#1296).
-- #674 (spec #667). Every list of current Conversations leaves archived ones out in the database. A Conversation's read
-- rule does not change (its person still opens an archived one), so each function that runs as its owner and names the
-- Conversations table, or the reader's own Conversations (own_conversations), either says what it does with
-- archived_at, or is decided below as needing nothing, with why. A new one fails here until it is decided. Since #1098
-- the mark is the Engine session's own: the functions that ask are the previous release's (ADR 0023) and the old lists'.
create temporary view conversation_table_readers as
with source as (
 select p.oid::regprocedure as fn,regexp_replace(regexp_replace(p.prosrc,'/\*.*?\*/',' ','g'),'--[^\n]*',' ','g') as body
 from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef)
select fn,body ~ '\yarchived_at\y' as asks from source where body ~ 'public\.(conversations|own_conversations)\y';

create temporary table decisions(fn text primary key, decision text not null check (decision in ('asks','exempt')), reason text not null check (btrim(reason)<>''));
insert into decisions
 select fn,'asks','lists current Conversations only or archived ones only, archives, restores or brings one back, or keeps the Engine''s mark of it, by archived_at' from unnest(array[
  'public.conversation_list(uuid,text,boolean,timestamptz,uuid,integer,text,text)','public.conversation_counts(uuid)',
  'public.archive_conversations(uuid,uuid[])','public.restore_conversations(uuid,uuid[])','public.restore_written_conversation()',
  'public.conversation_sessions_to_mark()','public.conversation_session_marked(uuid,boolean)','public.conversation_session_missing(uuid,boolean)']) fn
 union all select 'public.log_conversations_archived(uuid,uuid[],boolean)','exempt','logs an archive or a restore its person made on the session (#881); the mark is the Engine session''s own since #1098, and it lists no Conversations'
 union all select fn,'exempt','the worker''s slow drift check (#881): it lists and forgets the rows whose sessions are gone from the Engine, archived or not, and lists none to a person' from unnest(array['public.conversation_drift()','public.forget_conversations(uuid,text[])']) fn
 union all select 'public.conversation_sessions_later(uuid[])','exempt','the worker''s: it puts off the Engine marks of the Conversations the worker names, whichever way they go, and lists none'
 union all select 'public.conversations_of_sessions(uuid,text[])','exempt','the server''s as it starts (#4650): it finds the Conversations on the sessions the Engine runs a Turn on now, archived or not, since a running Turn is followed to its end, and lists none to a person'
 union all select 'public.agent_answer_browsers(uuid,uuid,uuid,uuid)','exempt','the server''s (#5081): it says on which browsers one person is told that the Conversation the server names was answered, archived or not, since a message they wrote there is still theirs to hear of; it lists no Conversations'
 union all select 'public.agent_turn(uuid,jsonb)','exempt','inside the database only, for the tools an Agent acts with by a person''s right (#5051, #5559): it finds whose the one Conversation is that an Agent''s Turn runs in, archived or not, since the message the Turn answers is still that person''s; it lists no Conversations'
 union all select 'public.agent_question_for_agent(jsonb,text,jsonb)','exempt','the server''s, for the Engine''s plugin (#5559): it asks whether the one Conversation an Agent''s Turn runs in is the person''s own, archived or not, since the Turn there answers them; it lists none'
 union all select 'public.agent_recall(uuid,text,text[],text)','exempt','the server''s, for the Engine''s plugin (#3902): it says which sessions an Agent may recall in a chat, archived or not, since its person still opens an archived one; it answers session ids alone and lists none to a person'
 union all select 'public.log_conversation_archive(uuid,boolean,uuid)','exempt','inside the database only: it writes the log row of the one Conversation an archive, a restore or a message just changed, and lists none'
 union all select fn,'exempt','answers for, or writes in, the one Conversation its caller names, archived or not: an archived Conversation still opens and reads as it was, and a message its person or an Administrator writes there brings it back (restore_written_conversation); it lists no Conversations' from unnest(array[
  'public.conversation_agent(uuid,uuid)','public.conversation_handovers(uuid)','public.conversation_live_run(uuid)','public.conversation_stop_target(uuid,uuid)',
  'public.conversation_can_act(uuid,uuid,uuid)','public.record_conversation_writer(uuid,uuid,uuid,uuid,bigint,text)',
  'public.conversation_working_for(uuid)','public.send_conversation_message(uuid,uuid,uuid,text,uuid,text,uuid)','public.reserve_conversation_turn(uuid,uuid,uuid,uuid,text)',
  'public.reserve_conversation_run(uuid,uuid,uuid,uuid,text)','public.reserve_conversation_files(uuid,uuid,uuid,jsonb)','public.reserve_conversation_files(uuid,uuid,uuid,jsonb,uuid)','public.discard_conversation_files(uuid,uuid,uuid)','public.discard_conversation_files(uuid,uuid,uuid,uuid)',
  'public.claim_conversation_turn(uuid)','public.set_conversation_model(uuid,uuid,jsonb)','public.answer_question(uuid,uuid,bigint,integer,text,uuid,integer[])',
  'public.decide_permission(uuid,uuid,bigint,text)','public.mark_hand_done(uuid,uuid,bigint)','public.postpone_app_card(uuid,uuid,bigint)',
  'public.stop_conversation_handovers(uuid,uuid)','public.can_see_conversation_agent(uuid,uuid)','public.lead_key_settle(uuid)','public.conversation_agent_access(uuid)',
  'public.pin_run_model(uuid,uuid)','public.refuse_run_model(uuid,uuid)','public.refuse_conversation_model(uuid,uuid,jsonb)','public.answer_agent_request(uuid,bigint,boolean,text)']) fn
 union all select 'public.start_engine_conversation(uuid,uuid,uuid,text)','exempt','a send on the Engine (#876, #883) in the one Conversation its caller names: the app brings an archived one back in its Engine, where the mark is kept since #1098, and it lists no Conversations'
 union all select fn,'exempt','asks whether a person may send in the one Conversation its caller names (#4324), archived or not: a message sent there brings it back; it lists none' from unnest(array[
  'public.conversation_may_send(uuid,uuid,uuid)','public.conversation_writer_may_send(uuid,bigint,text)']) fn
 union all select 'public.log_outside_assistant_act(uuid,uuid,text,text)','exempt','the Activity log row of an act an Outside assistant made (#2136: a message, a steer, a stop, an answer, a Permission choice) in the one Conversation its caller names, archived or not: it reads that row for its Agent and lists no Conversations'
 union all select 'public.branch_conversation(uuid,uuid,uuid,uuid,text)','exempt','a branch (#1491) of the one Conversation its caller names, archived or not, into a new row of theirs: it reads that row for its Agent and lists no Conversations'
 union all select 'public.branch_conversation_row(uuid,uuid,uuid,uuid,text)','exempt','a branch (#1491, #1694) of the one Conversation its caller names, archived or not, into a new row of theirs, answering the row of that Engine session: it reads that row for its Agent and lists no Conversations'
 union all select 'public.adopt_branch_conversation(uuid,text,text,uuid)','exempt','the worker''s adoption (#1694) of a branch''s Engine copy with no row: it reads the one Conversation the parent session names, archived or not, for its person and Agent, and lists no Conversations'
 union all select 'public.import_engine_conversation(uuid,uuid,uuid,uuid,text)','exempt','a session from another app imported on the Engine (#1498) into the one Conversation its caller names: it finds the Company''s row already holding that session, archived or not, to give it again to its person or refuse it to another, and lists no Conversations'
 union all select 'public.record_permission_allowed(uuid,uuid,text[])','exempt','who allowed a command for good on the one Conversation its caller names (#883): it reads that row for its Agent, archived or not, and lists no Conversations'
 union all select fn,'exempt','the Agent''s hold for an Always allow on the one Conversation its caller names (#1125): it reads that row for its Agent, archived or not, and lists no Conversations' from unnest(array[
  'public.begin_permission_delivery(uuid,uuid)','public.end_permission_delivery(uuid,uuid,timestamptz)']) fn
 union all select 'public.hold_conversation_session(uuid,uuid,text,text)','exempt','keeps the session id the Engine made for the one Conversation its caller names (#1473): archived or not, it lists no Conversations'
 union all select fn,'exempt','an Agent''s Run in one Conversation, carried by the worker or by the Run''s own tool call: archiving stopped the Run there and closed what it asked (stop_conversation_work), and a Run closing later writes its end and asks nothing (#671)' from unnest(array[
  'public.close_conversation_run(uuid,text,text,text,text,bigint,bigint,boolean)','public.close_conversation_run(uuid,text,text,text,text,bigint,bigint,boolean,jsonb,text[])','public.track_run_question(uuid,text,jsonb,boolean,timestamptz)',
  'public.track_run_permission(uuid,text,jsonb,boolean,timestamptz,timestamptz,text)','public.settle_permission(bigint,text)',
  'public.agent_show_card(uuid,text,text,text,text,jsonb)','public.agent_save_rule(uuid,text,text,text)','public.agent_propose_change(uuid,text,text,text,text,text,jsonb,text)',
  'public.agent_ask_to_open(uuid,text,text,text)','public.lead_agent_profile(uuid,text,text,text)','public.lead_create_agent(uuid,text,text,text,text,text[],text,text,boolean,boolean)',
  'public.lead_request_agent(uuid,text,text,text,text,text[],text,text)','public.lead_agent_temperament(uuid,text,text,text)',
  'public.command_handover(uuid,uuid,uuid,uuid,text,text,text)','public.begin_handover(bigint)',
  'public.close_handover_follow_up(bigint,text,text,text)','public.handover_writer(bigint)','public.open_conversation_runs(uuid,uuid,bigint)','public.stopped_runs_open()',
  'public.stop_open_handovers(uuid,bigint)','public.pin_run_history(uuid,uuid)','public.queue_unknown_start(public.conversation_run_reservations)']) fn
 union all select fn,'exempt','reads an Agent''s own state across the Conversations it is in (whether it works now, may move, what it was allowed, what it suggested): archiving a Conversation changes nothing the Agent did or holds' from unnest(array[
  'public.agent_move_blocked(uuid)','public.move_company_profile(uuid)','public.rule_suggestions_sent_to(uuid)']) fn
 union all select fn,'exempt','makes a Conversation, which is current, or finds the one it made before' from unnest(array[
  'public.choose_work_mode(uuid,text)','public.open_lead_conversation(uuid,uuid,uuid,text)']) fn
 union all select fn,'exempt','answers for, or writes in, the one Conversation its caller names (#764, #767): a message stored as its sender''s turn there (a message its person writes in an archived one brings it back), or the stamp of what changed in it; it lists no Conversations' from unnest(array[
  'public.queue_conversation_turn(uuid,uuid,uuid,uuid,text,boolean)']) fn
 union all select fn,'exempt','a trigger: it runs on a write the table''s own rules admitted and answers no caller; it stamps the one Conversation''s newest message' from unnest(array[
  'public.keep_conversation_newest()']) fn
 union all select fn,'exempt','writes its caller''s own pin or read mark on the Conversations they name (#1479), archived or not (archiving unpins in the app), and lists none' from unnest(array[
  'public.pin_conversations(uuid,uuid[],boolean)','public.read_conversations(uuid,uuid[],boolean,timestamptz,timestamptz[])']) fn
 union all select 'public.snooze_conversations(uuid,uuid[],timestamp with time zone)','exempt','writes its caller''s own snooze mark on the Conversations they name (#3909), archived or not, and lists none'
 union all select 'public.chats_left_known(uuid)','exempt','answers, by id, what its caller marked or was asked on their own Conversations (#5560), archived or not; the chats that ended on a question are read from the Engine, where the app leaves out the archived ones by the session''s own mark'
 union all select 'public.chat_question_not_needed(uuid,uuid,bigint)','exempt','writes its caller''s own mark of a reply as not needed on the one Conversation they name (#5560), archived or not, and lists none'
 union all select 'public.remove_agent_for_good(uuid,uuid)','exempt','removes every Conversation with the Agent an Owner removes for good (#1099), archived or not, once the Engine deleted its profile and sessions; it lists none'
 union all select fn,'exempt','deletes, or asks whether it can delete, the one Conversation of its own its caller names (#1261), archived or not, once the Engine deleted its session; it lists none' from unnest(array[
  'public.conversation_deletable(uuid,uuid)','public.delete_conversation(uuid,uuid,text,text)']) fn
 union all select 'public.drop_unsent_conversation(uuid,uuid)','exempt','lets go the one row its caller''s refused first send wrote (#3028, was #2925), never an archived one; it lists none'
 union all select 'public.record_main_agent_removal(uuid,text,uuid,uuid,text,double precision)','exempt','removes every Conversation with the Agent the main Agent removed for an Administrator (#1136), archived or not, once the Engine deleted its profile and sessions, as remove_agent_for_good does; it lists none'
 union all select 'public.rename_agent(uuid,uuid,text,uuid)','exempt','renames the Agent on every Conversation it is linked to (#4165), archived or not, and lists none';

select set_eq($$select fn::text from conversation_table_readers$$,$$select coalesce(to_regprocedure(fn)::text,fn) from decisions$$,
 'every function that reads the Conversations table as its owner is decided, and the table names no other');
select is_empty($$select r.fn::text from conversation_table_readers r join decisions d on to_regprocedure(d.fn)=r.fn where d.decision='asks' and not r.asks$$,
 'each one decided to ask names archived_at');

create function public.conversation_archive_fixture_forgets(c uuid) returns bigint language sql stable security definer set search_path='' as $$
 select count(*) from public.own_conversations(c) $$;
create function public.conversation_archive_fixture_asks(c uuid) returns bigint language sql stable security definer set search_path='' as $$
 select count(*) from public.conversations where company_id=c and archived_at is null $$;
select ok(not (select asks from conversation_table_readers where fn='public.conversation_archive_fixture_forgets(uuid)'::regprocedure),'a function that forgets archived Conversations is found');
select ok((select asks from conversation_table_readers where fn='public.conversation_archive_fixture_asks(uuid)'::regprocedure),'one that names archived_at passes');
select * from finish();
rollback;
