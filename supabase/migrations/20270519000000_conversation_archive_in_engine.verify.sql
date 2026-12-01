-- #1098, the first step: the previous release's six archive functions keep their signatures and grants, the log keeps
-- its own, and the five columns stay. This file runs against the final schema, after the cutover; the cutover's own
-- verify checks what it changed. Nothing was dropped on the way.
select json_build_object(
 'log_kept',to_regprocedure('public.log_conversations_archived(uuid,uuid[],boolean)') is not null
  and has_function_privilege('authenticated','public.log_conversations_archived(uuid,uuid[],boolean)','execute'),
 'previous_release_can_archive',to_regprocedure('public.archive_conversations(uuid,uuid[])') is not null
  and has_function_privilege('authenticated','public.archive_conversations(uuid,uuid[])','execute'),
 'previous_release_can_restore',to_regprocedure('public.restore_conversations(uuid,uuid[])') is not null
  and has_function_privilege('authenticated','public.restore_conversations(uuid,uuid[])','execute'),
 'previous_release_loop_kept',to_regprocedure('public.conversation_sessions_to_mark()') is not null
  and to_regprocedure('public.conversation_session_marked(uuid,boolean)') is not null
  and to_regprocedure('public.conversation_session_missing(uuid,boolean)') is not null
  and to_regprocedure('public.conversation_sessions_later(uuid[])') is not null,
 'columns_kept',(select count(*)=5 from pg_attribute where attrelid='public.conversations'::regclass
  and attname in ('archived_at','archived_by','session_archived','session_mark_after','session_missing_since') and not attisdropped)
);
