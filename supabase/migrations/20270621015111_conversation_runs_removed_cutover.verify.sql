-- #1511, the cutover: no switch is left, nothing of a Conversation's Run is kept on its row or done by a function, the
-- reads that counted a Conversation's Run read no column of it, and branching and importing ask no switch.
select json_build_object(
 'switch_gone',not exists(select 1 from information_schema.columns where table_schema='public' and table_name='companies' and column_name='conversation_socket'),
 'run_columns_gone',not exists(select 1 from information_schema.columns where table_schema='public' and table_name='conversations' and column_name in ('open_runs','unseen_run')),
 'run_functions_gone',(select bool_and(to_regproc('public.'||f) is null) from unnest(array['hold_conversation_run','let_go_conversation_run',
   'held_conversation_runs','end_conversation_run','agent_open_run','conversation_archive_stops','conversation_work_stops']) f),
 'session_hold_kept',has_function_privilege('service_role','public.hold_conversation_session(uuid,uuid,text,text)','execute')
  and not has_function_privilege('authenticated','public.hold_conversation_session(uuid,uuid,text,text)','execute'),
 'readers_ask_no_switch',(select bool_and(position('conversation_socket' in pg_get_functiondef(f))=0) from unnest(array[
   'public.branch_conversation(uuid,uuid,uuid,uuid,text)'::regprocedure,'public.import_engine_conversation(uuid,uuid,uuid,uuid,text)'::regprocedure]) f),
 'grants_kept',has_function_privilege('authenticated','public.agent_work(uuid)','execute')
  and not has_function_privilege('authenticated','public.agent_move_blocked(uuid)','execute')
  and has_function_privilege('service_role','public.branch_conversation(uuid,uuid,uuid,uuid,text)','execute')
  and not has_function_privilege('authenticated','public.import_engine_conversation(uuid,uuid,uuid,uuid,text)','execute')
);
