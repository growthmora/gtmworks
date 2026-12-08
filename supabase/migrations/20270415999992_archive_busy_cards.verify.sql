-- #670, #671: a note's Run has a place to be stopped, archiving, restoring and the question of what archiving stops are
-- the signed-in Member's own, the stopping is inside the database alone, a stopped Run keeps no new wait, a start on its
-- way keeps its stop, and a channel's work is told to its Members alone.
-- The old board's functions this checked were dropped by 20270609000001_old_board_dropped_cutover.sql (#1296), whose own
-- check proves them gone.
-- What this checked of a Conversation's Run was removed by 20270621015111_conversation_runs_removed_cutover.sql (#1511),
-- whose own check proves it gone.
select json_build_object(
 'note_place',exists(select 1 from information_schema.columns where table_schema='public' and table_name='stopped_runs' and column_name='note_id')
  and position('num_nonnulls' in (select pg_get_constraintdef(oid) from pg_constraint where conname='stopped_runs_one_place' and conrelid='public.stopped_runs'::regclass))>0,
 'note_runs_stopped',position('public.note_runs' in pg_get_functiondef('public.stopped_runs_open()'::regprocedure))>0,
 'inside_only',(select bool_and(not has_function_privilege(r,f,'execute')) from unnest(array[
  'public.stop_conversation_work(uuid)','public.stop_channel_work(uuid,uuid)','public.channel_work_stops(uuid)']) f,
  unnest(array['anon','authenticated','service_role']) r),
 'as_definer',(select count(*)=2 and bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
  where oid in ('public.stop_conversation_work(uuid)'::regprocedure,'public.stop_channel_work(uuid,uuid)'::regprocedure)),
 'stopped_asks_nothing',(select bool_and(position('public.stopped_runs' in pg_get_functiondef(f))>0) from unnest(array[
  'public.track_run_question(uuid,text,jsonb,boolean,timestamptz)'::regprocedure,
  'public.track_run_permission(uuid,text,jsonb,boolean,timestamptz,timestamptz,text)'::regprocedure,
  'public.agent_show_card(uuid,text,text,text,text,jsonb)'::regprocedure,'public.channel_show_card(bigint,text,text,text,text,jsonb)'::regprocedure,
  'public.track_channel_question(bigint,text,jsonb,boolean,timestamptz)'::regprocedure,
  'public.track_channel_permission(bigint,text,jsonb,boolean,timestamptz,timestamptz,text)'::regprocedure]) f),
 'stop_kept_on_starts',(select count(*)=3 from information_schema.columns where table_schema='public' and column_name='stop_at_start'
  and table_name in ('conversation_run_reservations','note_runs','channel_runs')),
 'hand_closes',public.reply_card_valid('hand','closed','{"app":"WordPress","line":"Press Publish.","rows":[]}'::jsonb)
);
