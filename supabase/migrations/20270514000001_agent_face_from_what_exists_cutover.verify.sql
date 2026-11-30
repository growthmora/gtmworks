-- #1092, the cutover: the face's and the work's reads name only what exists, keep the previous release's signatures and
-- grants, and drop nothing. The Routines a profile runs now are the web server's held read (#1035), merged over the
-- database's answer, and a Run's failure is no failure any more: no switched-off table is read to find one.
select json_build_object(
 'signatures_kept',to_regprocedure('public.agent_face_states(uuid)') is not null
  and to_regprocedure('public.agent_work(uuid)') is not null
  and to_regprocedure('public.see_agent_failure(uuid,uuid,uuid,bigint)') is not null,
 'grants_kept',has_function_privilege('authenticated','public.agent_face_states(uuid)','execute')
  and has_function_privilege('authenticated','public.agent_work(uuid)','execute')
  and has_function_privilege('authenticated','public.see_agent_failure(uuid,uuid,uuid,bigint)','execute'),
 'no_switched_off_table',(select bool_and(position(n in pg_get_functiondef('public.agent_work(uuid)'::regprocedure))=0
   and position(n in pg_get_functiondef('public.agent_face_states(uuid)'::regprocedure))=0) from unnest(array[
   'public.channels','public.channel_runs','public.channel_messages','public.channel_permissions','public.channel_people',
   'public.reply_cards','public.work_cards','public.work_stages','public.work_comments','public.approval_steps',
   'public.agent_handovers','public.note_runs','public.agent_rules','public.lead_agent_requests',
   'public.agent_access_requests','public.agent_change_proposals','public.routine_runs_open','public.routine_results',
   'public.conversation_run_ends']) n),
 'reads_what_exists',position('open_runs' in pg_get_functiondef('public.agent_work(uuid)'::regprocedure))>0
  and position('last_message_at' in pg_get_functiondef('public.agent_work(uuid)'::regprocedure))>0
  and position('agent_key_waits' in pg_get_functiondef('public.agent_face_states(uuid)'::regprocedure))>0,
 'marks_kept',(select count(*)=2 from pg_attribute where attrelid='public.agent_reader_marks'::regclass
   and attname in ('failure_seen_at','woken_at') and not attisdropped),
 'tables_kept',to_regclass('public.routine_runs_open') is not null and to_regclass('public.routine_results') is not null
  and to_regclass('public.agent_handovers') is not null and to_regclass('public.note_runs') is not null
  and to_regclass('public.agent_key_waits') is not null
);
