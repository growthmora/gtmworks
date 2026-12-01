-- #1098, the cutover: the three functions this release calls name none of gtmworks's own archive mark, the five columns
-- and the previous release's six functions stay, and nothing is dropped.
select json_build_object(
 'log_only_logs',position('archived_at' in pg_get_functiondef('public.log_conversations_archived(uuid,uuid[],boolean)'::regprocedure))=0
  and position('session_archived' in pg_get_functiondef('public.log_conversations_archived(uuid,uuid[],boolean)'::regprocedure))=0,
 'stops_read_no_mark',position('archived_at' in pg_get_functiondef('public.conversation_archive_stops(uuid,uuid[])'::regprocedure))=0,
 'send_writes_no_mark',position('archived_at' in pg_get_functiondef('public.start_engine_conversation(uuid,uuid,uuid,text)'::regprocedure))=0
  and position('log_conversation_archive' in pg_get_functiondef('public.start_engine_conversation(uuid,uuid,uuid,text)'::regprocedure))=0,
 'grants_kept',has_function_privilege('authenticated','public.log_conversations_archived(uuid,uuid[],boolean)','execute')
  and has_function_privilege('authenticated','public.conversation_archive_stops(uuid,uuid[])','execute')
  and has_function_privilege('authenticated','public.start_engine_conversation(uuid,uuid,uuid,text)','execute'),
 'previous_release_functions_kept',(select count(*)=6 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
  and p.proname in ('archive_conversations','restore_conversations','conversation_sessions_to_mark','conversation_session_marked','conversation_session_missing','conversation_sessions_later')),
 'columns_kept',(select count(*)=5 from pg_attribute where attrelid='public.conversations'::regclass
  and attname in ('archived_at','archived_by','session_archived','session_mark_after','session_missing_since') and not attisdropped)
);
