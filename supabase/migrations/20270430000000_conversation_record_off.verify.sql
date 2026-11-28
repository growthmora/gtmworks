-- #883, the first step: the send's check and the main Agent's first Conversation under this release's own names, on the
-- Engine with no Company switch and nothing of the old record; the previous release's names are kept.
select json_build_object(
 'send_has_no_switch',position('engine_conversations' in pg_get_functiondef('public.start_engine_conversation(uuid,uuid,uuid,text)'::regprocedure))=0
  and position('''old''' in pg_get_functiondef('public.start_engine_conversation(uuid,uuid,uuid,text)'::regprocedure))=0,
 'send_reads_no_old_record',position('conversation_messages' in pg_get_functiondef('public.start_engine_conversation(uuid,uuid,uuid,text)'::regprocedure))=0
  and position('conversation_queued_turns' in pg_get_functiondef('public.start_engine_conversation(uuid,uuid,uuid,text)'::regprocedure))=0,
 'first_conversation_on_the_engine',position('engine_conversations' in pg_get_functiondef('public.open_lead_conversation(uuid,uuid,uuid,text)'::regprocedure))=0
  and position('conversation_messages' in pg_get_functiondef('public.open_lead_conversation(uuid,uuid,uuid,text)'::regprocedure))=0,
 'grants',has_function_privilege('authenticated','public.start_engine_conversation(uuid,uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.start_engine_conversation(uuid,uuid,uuid,text)','execute')
  and not has_function_privilege('authenticated','public.open_lead_conversation(uuid,uuid,uuid,text)','execute')
  and has_function_privilege('service_role','public.open_lead_conversation(uuid,uuid,uuid,text)','execute'),
 'previous_names_kept',to_regprocedure('public.open_engine_conversation(uuid,uuid,uuid,text)') is not null
  and to_regprocedure('public.open_first_conversation(uuid,uuid,uuid,text)') is not null,
 'old_record_kept',to_regclass('public.conversation_messages') is not null and to_regclass('public.conversation_attachments') is not null
  and to_regclass('public.conversation_queued_turns') is not null and to_regclass('public.conversation_run_ends') is not null
  and to_regclass('public.conversation_run_notes') is not null and to_regclass('public.conversation_run_reservations') is not null
);
