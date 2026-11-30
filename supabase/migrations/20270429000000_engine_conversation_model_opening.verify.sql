-- #882: the row marks the Conversation the main Agent opened; a send answers the model and the opening; the face counts an Engine Run.
select json_build_object(
 'lead_opening_column',(select column_default from information_schema.columns where table_schema='public' and table_name='conversations' and column_name='lead_opening')='false',
 -- Since #883 the send's check is start_engine_conversation, which open_engine_conversation hands over to. #1095's
 -- cutover takes the send's model and model_before out: the app names no model, so the Engine uses the Agent's own.
 'send_answers_no_model',position('existing.model' in pg_get_functiondef('public.start_engine_conversation(uuid,uuid,uuid,text)'::regprocedure))=0
  and position('model_before' in pg_get_functiondef('public.start_engine_conversation(uuid,uuid,uuid,text)'::regprocedure))=0,
 'work_counts_open_runs',position('open_runs' in pg_get_functiondef('public.agent_work(uuid)'::regprocedure))>0,
 'refuse_model_signed_in_only',has_function_privilege('authenticated','public.refuse_conversation_model(uuid,uuid,jsonb)','execute')
  and not has_function_privilege('anon','public.refuse_conversation_model(uuid,uuid,jsonb)','execute'),
 'worker_only',has_function_privilege('service_role','public.held_conversation_runs()','execute')
  and not has_function_privilege('authenticated','public.held_conversation_runs()','execute')
  and has_function_privilege('service_role','public.let_go_conversation_run(uuid,text,boolean)','execute')
  and not has_function_privilege('authenticated','public.let_go_conversation_run(uuid,text,boolean)','execute'),
 'grants_kept',has_function_privilege('authenticated','public.open_engine_conversation(uuid,uuid,uuid,text)','execute')
  and not has_function_privilege('authenticated','public.open_first_conversation(uuid,uuid,uuid,text)','execute')
  and has_function_privilege('service_role','public.open_first_conversation(uuid,uuid,uuid,text)','execute')
);
