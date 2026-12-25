-- #5081: the switch is on for everyone and set by its own person alone; whose browsers are told is the server's to ask.
select json_build_object(
 'on_by_default',(select column_default='true' and is_nullable='NO' from information_schema.columns where table_schema='public' and table_name='people' and column_name='answers_told'),
 'set_by_the_person',has_function_privilege('authenticated','public.set_answers_told(boolean)','execute') and not has_function_privilege('anon','public.set_answers_told(boolean)','execute')
  and not has_function_privilege('service_role','public.set_answers_told(boolean)','execute'),
 'asked_by_the_server',has_function_privilege('service_role','public.agent_answer_browsers(uuid,uuid,uuid,uuid)','execute') and not has_function_privilege('authenticated','public.agent_answer_browsers(uuid,uuid,uuid,uuid)','execute')
  and not has_function_privilege('anon','public.agent_answer_browsers(uuid,uuid,uuid,uuid)','execute'),
 'run_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc where oid=any(array['public.set_answers_told(boolean)'::regprocedure,'public.agent_answer_browsers(uuid,uuid,uuid,uuid)'::regprocedure]))
);
