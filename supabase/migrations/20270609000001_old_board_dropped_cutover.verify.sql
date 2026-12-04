-- #1296, the cutover: the old board's 14 tables are gone, with the triggers that made old Cards, the keys into the board
-- and the policies that ran its checks, the two on the creatives bucket replaced by two that keep the board's files
-- closed without a dropped name; the Activity log keeps its rows naming an old Card, and a Waiting item keeps its
-- card_id column. supabase/tests/old_board_dropped.sql scans every function, trigger, view, policy and key for a dropped name.
select json_build_object(
 'tables_gone',(select bool_and(to_regclass('public.'||t) is null) from unnest(array['work_cards','work_stages','work_labels','work_card_labels',
  'work_checklist','work_activity','work_creatives','work_versions','work_comments','work_attachments','work_assignees','work_card_moves',
  'work_card_visits','approval_steps']) t),
 'triggers_gone',not exists(select 1 from pg_trigger where not tgisinternal and tgname in ('conversation_reply_card','channel_runs_card','channel_messages_card')),
 'keys_gone',not exists(select 1 from pg_constraint where conname in ('waiting_items_company_id_card_id_fkey','waiting_items_company_id_card_id_note_id_fkey',
  'note_runs_company_id_card_id_note_id_fkey','channel_notes_card_id_fkey')),
 'policies_gone',not exists(select 1 from pg_policies where (schemaname,tablename,policyname) in (('public','note_runs','card_agent_visible'),
  ('public','note_runs','card_agent_visible_write'),('storage','objects','card_file_visible'),('storage','objects','card_file_visible_write'))),
 'old_board_files_closed',(select count(*)=2 from pg_policies where schemaname='storage' and tablename='objects' and permissive='RESTRICTIVE'
  and roles='{authenticated}' and (policyname,cmd) in (('old_board_files_closed','SELECT'),('old_board_files_closed_write','INSERT')))
  and not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname like 'old_board_files_closed%'
  and coalesce(qual,with_check) ~ '(work_|can_see_card)'),
 'functions_gone',to_regproc('public.board_cards') is null and to_regproc('public.can_see_card') is null and to_regproc('public.agent_write') is null
  and to_regproc('public.work_stage_place') is null and to_regproc('public.conversation_stamp') is null,
 'card_columns_kept',(select count(*)=3 from information_schema.columns where table_schema='public' and column_name='card_id'
  and table_name in ('waiting_items','note_runs','channel_notes')),
 'log_keeps_card_id',exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_log' and column_name='card_id')
);
