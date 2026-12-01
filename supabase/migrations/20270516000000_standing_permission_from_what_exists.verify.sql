-- #1094 (spec #1089): a standing permission's functions read the present path's record and no old reply card, a
-- Conversation's archive reaches only what exists, and the Member guard names no switched-off Grant. Nothing is dropped.
select json_build_object(
 'permissions_read_the_present_record',(select bool_and(position('agent_permission_allowed' in pg_get_functiondef(f))>0)
   from unnest(array['public.agent_permission_grants(uuid,uuid)','public.agent_permission_inflight(uuid,uuid)']::regprocedure[]) f),
 'permissions_read_no_reply_card',(select bool_and(position('reply_cards' in pg_get_functiondef(f))=0 and position('channel_permissions' in pg_get_functiondef(f))=0
   and position('channel_runs' in pg_get_functiondef(f))=0)
   from unnest(array['public.agent_permission_grants(uuid,uuid)','public.agent_permission_inflight(uuid,uuid)','public.agent_permission_sending(uuid,uuid)']::regprocedure[]) f),
 'revokes_still_guarded',(select bool_and(position('agent_permission_revoked' in pg_get_functiondef(f))>0)
   from unnest(array['public.agent_permission_grants(uuid,uuid)','public.agent_permission_inflight(uuid,uuid)']::regprocedure[]) f)
  and (select bool_and(position('check_permission_revoke' in pg_get_functiondef(f))>0)
   from unnest(array['public.agent_permission_inflight(uuid,uuid)','public.agent_permission_sending(uuid,uuid)']::regprocedure[]) f),
 'archive_reaches_what_exists',position('stop_conversation_work' in pg_get_functiondef('public.archive_conversations(uuid,uuid[])'::regprocedure))=0
  and position('stop_conversation_work' in pg_get_functiondef('public.log_conversations_archived(uuid,uuid[],boolean)'::regprocedure))=0
  and position('agent_handovers' in pg_get_functiondef('public.conversation_work_stops(uuid)'::regprocedure))=0
  and position('open_runs' in pg_get_functiondef('public.conversation_work_stops(uuid)'::regprocedure))>0
  and position('conversation_title' in pg_get_functiondef('public.log_conversation_archive(uuid,boolean,uuid)'::regprocedure))=0,
 'member_guard_names_no_grant',position('grant_' in pg_get_functiondef('public.guard_member()'::regprocedure))=0
  and exists(select 1 from pg_trigger where tgrelid='public.members'::regclass and tgname='member_guard' and tgenabled='O'),
 'callers_keep_their_grants',has_function_privilege('authenticated','public.agent_permission_grants(uuid,uuid)','execute')
  and has_function_privilege('authenticated','public.agent_permission_inflight(uuid,uuid)','execute')
  and has_function_privilege('authenticated','public.agent_permission_sending(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.agent_permission_grants(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.agent_permission_sending(uuid,uuid)','execute'),
 'nothing_dropped',to_regclass('public.reply_cards') is not null and to_regclass('public.channel_permissions') is not null
  and to_regclass('public.agent_handovers') is not null
  and to_regprocedure('public.stop_conversation_work(uuid)') is not null and to_regprocedure('public.conversation_title(uuid,text)') is not null
  and exists(select 1 from information_schema.columns where table_schema='public' and table_name='members' and column_name='grant_publishing')
);
