-- drops tables
-- #1296, spec #1290: the old board's 14 tables are dropped, with everything in the database that exists only for them.
-- The old board was switched off by #846, the first of ADR 0036 item 6's two stages; this is the second, on Omar's yes
-- to the spec (vault decision 0104). The install backs up and checks the archive before this runs (#1295, ADR 0023).
--
-- It is a cutover because v0.3.0, the latest release, still reads the old board and still writes conversation_messages,
-- whose trigger makes old Cards: an install applies it only once this release answers, and the previous release serves
-- untouched until then. Nothing a person sees changes: the board is the Engine's Kanban board (#831). The Activity log
-- keeps every row, including those naming an old Card by its card_id, which is a plain column of company_log.
--
-- The functions dropped are every one whose body names one of the 14 tables, the four that only call one of those
-- (agent_write, answer_channel_start, record_good_morning, work_stage_place), and the eleven that only ran as a trigger
-- on one of the 14 and name no table (guard_card_channel, guard_card_conversation, guard_note_edit, guard_work_assignee,
-- guard_work_stage_kind, refuse_note_delete, resolve_waiting_on_card, stamp_card_visit, stamp_note_time,
-- work_comment_author, work_stage_key_guard); none is called by product code. No table outside the group uses one as a
-- default or a check. Four policies outside the group ran can_see_card or
-- can_see_card_file, which answer true for every Card once none is left: the restrictive note_runs policies
-- card_agent_visible and card_agent_visible_write, and the restrictive storage policies card_file_visible and
-- card_file_visible_write. The two on note_runs restricted nothing more after the drop, so each goes with its function.
-- The two on storage do not go alone: the old board's files stay in the creatives bucket (none is deleted), and without
-- them any Member would read a file of a Card the Member could not see. Their place is taken by two restrictive policies
-- that name no dropped table and fail closed: in the creatives bucket a signed-in person reads and writes only a file at
-- a Company's top folder or under its conversations/ or channels/ folders, which keep their own policies. Every other
-- folder there, a Card's own (<company>/<card>/) among them, held only the old board's files, which nothing reads since
-- the board was switched off (#846); they stay in storage for a backup or the service key, never for a person.
--
-- Nothing is dropped with cascade: a dependent this list missed stops the migration instead of leaving with it.

-- A cutover never lands in the transaction that applied a migration of the first stage. An installer from before ADR
-- 0023 applies every migration in one transaction before it starts anything: it fails here, the whole transaction rolls
-- back, and the release it runs keeps serving on the schema it was built for.
do $$ begin
 if to_regclass('gtmworks_install.schema_migrations') is not null then
  if exists(select 1 from gtmworks_install.schema_migrations m where m.name not like '%\_cutover.sql' and m.xmin=pg_current_xact_id()::xid) then
   raise exception 'This update is finished by the installer it downloaded: run sh scripts/install.sh update again. The database and the running release were not changed.';
  end if;
 end if;
end $$;

-- A Waiting item naming an old Card is unreachable since #846; there is none on production. Its card_id column stays,
-- with its group's.
delete from public.waiting_items where card_id is not null;

-- The keys from tables that stay, or belong to another removal group, into the old board. Their card_id and note_id
-- columns stay for the groups that own them.
alter table public.waiting_items drop constraint waiting_items_company_id_card_id_fkey;
alter table public.waiting_items drop constraint waiting_items_company_id_card_id_note_id_fkey;
alter table public.note_runs drop constraint note_runs_company_id_card_id_note_id_fkey;
alter table public.channel_notes drop constraint channel_notes_card_id_fkey;

-- The triggers on other switched-off tables that made old Cards.
drop trigger conversation_reply_card on public.conversation_messages;
drop trigger channel_runs_card on public.channel_runs;
drop trigger channel_messages_card on public.channel_messages;

-- The policies outside the group that ran the old board's checks.
drop policy card_agent_visible on public.note_runs;
drop policy card_agent_visible_write on public.note_runs;
drop policy card_file_visible on storage.objects;
drop policy card_file_visible_write on storage.objects;
create policy old_board_files_closed on storage.objects as restrictive for select to authenticated
 using (bucket_id<>'creatives' or (storage.foldername(name))[2] is null or (storage.foldername(name))[2] in ('conversations','channels'));
create policy old_board_files_closed_write on storage.objects as restrictive for insert to authenticated
 with check (bucket_id<>'creatives' or (storage.foldername(name))[2] is null or (storage.foldername(name))[2] in ('conversations','channels'));

-- The five functions that take or return an old Card's row, then the tables with their indexes, policies, triggers,
-- identity sequences and grants, then every other function.
drop function public.card_wait(public.work_cards), public.crew(public.work_cards), public.board_cards(uuid),
 public.archived_cards(uuid), public.archived_card_list(uuid, text, uuid, bigint, timestamp with time zone, bigint, integer);

drop table public.approval_steps, public.work_activity, public.work_assignees, public.work_attachments,
 public.work_card_labels, public.work_card_moves, public.work_card_visits, public.work_checklist, public.work_comments,
 public.work_creatives, public.work_versions, public.work_labels, public.work_cards, public.work_stages;

drop function
 public.add_waiting_item(uuid, uuid, text, text, text, bigint, uuid, text),
 public.agent_run_facts(uuid, uuid),
 public.agent_states(uuid),
 public.agent_write(uuid, text, text, text, bigint, jsonb),
 public.answer_channel_start(bigint, integer, text, smallint),
 public.answer_note_start(bigint, integer, text),
 public.approval_actor(uuid, bigint),
 public.approval_card_guard(),
 public.approval_holds(uuid, bigint),
 public.archive_cards(uuid, bigint[]),
 public.archived_card_count(uuid),
 public.attach_files(uuid, bigint, bigint, jsonb),
 public.backfill_review_approvals(),
 public.begin_note_start(bigint),
 public.can_see_card(uuid, bigint),
 public.can_see_card_file(text),
 public.card_archive_stops(uuid, bigint[]),
 public.card_chat_person(uuid, bigint),
 public.change_work_card(uuid, bigint, text, jsonb, text),
 public.channel_board_card(uuid),
 public.channel_hand_to_agent(bigint, text, text, text, text, text),
 public.channel_reply_card(),
 public.channel_run_card(),
 public.close_handover_answer(bigint, text, text, text),
 public.close_handover_target(bigint, text, text, text),
 public.close_note_run(bigint, text, text, text, bigint, bigint),
 public.conversation_reply_card(),
 public.conversation_stamp(uuid),
 public.create_card_request(uuid, text, uuid, text),
 public.create_work_card(uuid, bigint, text, text, text),
 public.create_work_card(uuid, bigint, text, uuid),
 public.decide_approval(uuid, bigint, text, text, boolean, boolean),
 public.edit_card_note(uuid, bigint, text),
 public.edit_work_card(uuid, bigint, jsonb, text),
 public.good_morning_waits(uuid),
 public.guard_card_channel(),
 public.guard_card_conversation(),
 public.guard_note_edit(),
 public.guard_work_assignee(),
 public.guard_work_stage_kind(),
 public.handover_hand_to_agent(bigint, text, text, text, text, text),
 public.lead_hand_to_agent(uuid, text, text, text, text, text),
 public.log_card_activity(),
 public.log_card_comment(),
 public.log_note_edit(),
 public.move_work_card(uuid, bigint, bigint, text),
 public.move_work_card_to_column(uuid, bigint, text, text),
 public.note_mentions(),
 public.place_work_card(uuid, bigint, text, bigint, text),
 public.record_good_morning(uuid, uuid, text, date, timestamp with time zone, text, jsonb),
 public.refuse_note_delete(),
 public.remove_approval_step(uuid, bigint),
 public.reply_card_waits(public.reply_cards),
 public.required_work_stage(uuid, text),
 public.resolve_waiting_on_card(),
 public.restore_cards(uuid, bigint[], timestamp with time zone),
 public.save_approval_step(uuid, bigint, text, integer, uuid, public.member_role),
 public.schedule_approved_card(),
 public.stamp_card_visit(),
 public.stamp_note_time(),
 public.start_card_conversation(uuid, bigint, uuid),
 public.stop_card_work(uuid, bigint),
 public.stop_named_channel_run(public.channel_runs, text),
 public.undo_work_card_move(uuid, bigint),
 public.work_audit(),
 public.work_card_latest_move(uuid, bigint),
 public.work_card_moved(),
 public.work_card_place(),
 public.work_comment_author(),
 public.work_guard(),
 public.work_stage_column(uuid, text, text, integer),
 public.work_stage_key_guard(),
 public.work_stage_place();
