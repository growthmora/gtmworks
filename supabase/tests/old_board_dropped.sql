begin;
create extension if not exists pgtap with schema extensions;
select plan(7);
-- #1296 (spec #1290): after the migrations, nothing in the database names the old board. These are its 14 tables and
-- every function 20270609000001_old_board_dropped_cutover.sql drops (tests/old-board-off.test.mjs holds the list to
-- that file). A function's code is read without its comments: a comment that still names a dropped function runs nothing.
create temp table dropped(name text primary key);
insert into dropped(name) select unnest(array[
 'work_cards','work_stages','work_labels','work_card_labels','work_checklist','work_activity','work_creatives','work_versions',
 'work_comments','work_attachments','work_assignees','work_card_moves','work_card_visits','approval_steps',
 'add_waiting_item','agent_run_facts','agent_states','agent_write','answer_channel_start','answer_note_start','approval_actor',
 'approval_card_guard','approval_holds','archive_cards','archived_card_count','archived_card_list','archived_cards','attach_files',
 'backfill_review_approvals','begin_note_start','board_cards','can_see_card','can_see_card_file','card_archive_stops',
 'card_chat_person','card_wait','change_work_card','channel_board_card','channel_hand_to_agent','channel_reply_card',
 'channel_run_card','close_handover_answer','close_handover_target','close_note_run','conversation_reply_card',
 'conversation_stamp','create_card_request','create_work_card','crew','decide_approval','edit_card_note','edit_work_card',
 'good_morning_waits','guard_card_channel','guard_card_conversation','guard_note_edit','guard_work_assignee','guard_work_stage_kind',
 'handover_hand_to_agent','lead_hand_to_agent','log_card_activity','log_card_comment','log_note_edit','move_work_card',
 'move_work_card_to_column','note_mentions','place_work_card','record_good_morning','refuse_note_delete',
 'remove_approval_step','reply_card_waits','required_work_stage','resolve_waiting_on_card','restore_cards',
 'save_approval_step','schedule_approved_card','stamp_card_visit','stamp_note_time','start_card_conversation',
 'stop_card_work','stop_named_channel_run','undo_work_card_move','work_audit','work_card_latest_move','work_card_moved',
 'work_card_place','work_comment_author','work_guard','work_stage_column','work_stage_key_guard','work_stage_place']);
create function pg_temp.names_dropped(code text) returns text language sql stable as $$
 select string_agg(d.name,',' order by d.name) from dropped d where code ~ ('\m'||d.name||'\M') $$;

select is((select string_agg(c.relname,',') from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname in (select name from dropped)),null,'no table, view, sequence or index of the old board is left');
select is((select string_agg(p.proname,',') from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in (select name from dropped)),null,'no dropped function is left');
select is((select string_agg(p.proname||' names '||pg_temp.names_dropped(regexp_replace(p.prosrc,'--[^\n]*','','g')),'; ')
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and pg_temp.names_dropped(regexp_replace(p.prosrc,'--[^\n]*','','g')) is not null),null,
 'no function''s code in public names an old board table or a dropped function');
select is((select string_agg(t.tgname||' names '||pg_temp.names_dropped(pg_get_triggerdef(t.oid)),'; ') from pg_trigger t
  where not t.tgisinternal and pg_temp.names_dropped(t.tgname||' '||pg_get_triggerdef(t.oid)) is not null),null,
 'no trigger is, or runs, one of them');
select is((select string_agg(viewname,',') from pg_views where schemaname='public' and pg_temp.names_dropped(definition) is not null),null,
 'no view in public reads one of them');
select is((select string_agg(schemaname||'.'||tablename||'.'||policyname,',') from pg_policies
  where schemaname in ('public','storage') and pg_temp.names_dropped(coalesce(qual,'')||' '||coalesce(with_check,'')) is not null),null,
 'no policy runs one of them, the storage policies included');
select is((select string_agg(conname,',') from pg_constraint c join pg_namespace n on n.oid=c.connamespace
  where n.nspname='public' and c.contype='f' and pg_temp.names_dropped(pg_get_constraintdef(c.oid)) is not null),null,
 'no foreign key in public points into the old board');
select * from finish();
rollback;
