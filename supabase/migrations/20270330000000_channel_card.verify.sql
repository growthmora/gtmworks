-- #151's channel Card: one Card a channel, tied by the database alone, made once from a Run, with its quiet line and log
-- row; the channel's board read answers the caller only.
-- The old board's tables, triggers and functions this checked were dropped by 20270609000001_old_board_dropped_cutover.sql
-- (#1296), whose own check proves them gone.
select json_build_object(
 'note_takes_a_card',exists(select 1 from information_schema.columns where table_schema='public' and table_name='channel_notes' and column_name='card_id')
  and position('''card''' in pg_get_constraintdef((select oid from pg_constraint where conrelid='public.channel_notes'::regclass and conname='channel_notes_kind_check')))>0,
 'logged_from_its_source',position('''channel_cards''' in pg_get_constraintdef((select oid from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_source_check')))>0
  and position('''channel_replies''' in pg_get_constraintdef((select oid from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_source_check')))>0
  and position('''channel_handover_replies''' in pg_get_constraintdef((select oid from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_source_check')))>0
);
