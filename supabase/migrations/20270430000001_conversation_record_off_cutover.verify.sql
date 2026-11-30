-- #883, the cutover: the Company switch is gone, the previous release's names answer as this release's, and the face,
-- its "Working now", its Screen and an archive's confirmation read nothing of the old record, whose tables all stay.
select json_build_object(
 'switch_gone',not exists(select 1 from information_schema.columns where table_schema='public' and table_name='companies' and column_name='engine_conversations'),
 'previous_names_answer_as_this_release',position('start_engine_conversation' in pg_get_functiondef('public.open_engine_conversation(uuid,uuid,uuid,text)'::regprocedure))>0
  and position('open_lead_conversation' in pg_get_functiondef('public.open_first_conversation(uuid,uuid,uuid,text)'::regprocedure))>0,
 'previous_grants_kept',has_function_privilege('authenticated','public.open_engine_conversation(uuid,uuid,uuid,text)','execute')
  and not has_function_privilege('authenticated','public.open_first_conversation(uuid,uuid,uuid,text)','execute'),
 'work_reads_no_old_record',position('conversation_messages' in pg_get_functiondef('public.agent_work(uuid)'::regprocedure))=0
  and position('conversation_run_ends' in pg_get_functiondef('public.agent_work(uuid)'::regprocedure))=0,
 'open_run_from_the_row',position('open_runs' in pg_get_functiondef('public.agent_open_run(uuid,uuid)'::regprocedure))>0
  and position('conversation_messages' in pg_get_functiondef('public.agent_open_run(uuid,uuid)'::regprocedure))=0,
 'archive_stops_open_runs',position('open_runs' in pg_get_functiondef('public.conversation_work_stops(uuid)'::regprocedure))>0
  and position('conversation_queued_turns' in pg_get_functiondef('public.conversation_work_stops(uuid)'::regprocedure))=0,
 'moves_read_no_old_record',position('conversation_messages' in pg_get_functiondef('public.agent_move_blocked(uuid)'::regprocedure))=0
  and position('conversation_run_reservations' in pg_get_functiondef('public.agent_move_blocked(uuid)'::regprocedure))=0
  and position('open_runs' in pg_get_functiondef('public.agent_move_blocked(uuid)'::regprocedure))>0
  and position('conversation_messages' in pg_get_functiondef('public.move_company_profile(uuid)'::regprocedure))=0,
 'no_screen_hands',position('where false' in pg_get_functiondef('public.screen_hands(uuid)'::regprocedure))>0,
 'face_leaves_out_old_cards',position('waiting_list' in pg_get_functiondef('public.agent_face_states(uuid)'::regprocedure))=0
  and position('reply_cards' in pg_get_functiondef('public.agent_face_states(uuid)'::regprocedure))=0
  and position('waiting_items' in pg_get_functiondef('public.agent_face_states(uuid)'::regprocedure))=0,
 'old_record_kept',to_regclass('public.conversation_messages') is not null and to_regclass('public.conversation_run_resets') is not null
  and to_regclass('public.conversation_run_ran_out') is not null and to_regclass('public.conversation_notes') is not null
);
