-- #2137: the Team chat message's log function is the signed-in person's alone, runs as its owner with an empty search path,
-- takes the Agent and no caller's name, binds the assistant to the registered OAuth client and its live consent, and writes
-- the person, the Agent and `via`, never the words.
select json_build_object(
 'function_exists',to_regprocedure('public.log_outside_assistant_team_chat_message(uuid,uuid)') is not null,
 'no_caller_name',position('assistant text' in pg_get_function_arguments('public.log_outside_assistant_team_chat_message(uuid,uuid)'::regprocedure))=0
  and position('oauth_clients' in pg_get_functiondef('public.log_outside_assistant_team_chat_message(uuid,uuid)'::regprocedure))>0
  and position('oauth_consents' in pg_get_functiondef('public.log_outside_assistant_team_chat_message(uuid,uuid)'::regprocedure))>0,
 'signed_in_only',has_function_privilege('authenticated','public.log_outside_assistant_team_chat_message(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.log_outside_assistant_team_chat_message(uuid,uuid)','execute')
  and not has_function_privilege('service_role','public.log_outside_assistant_team_chat_message(uuid,uuid)','execute'),
 'runs_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
  where oid='public.log_outside_assistant_team_chat_message(uuid,uuid)'::regprocedure),
 'names_people_only',position('actor_id' in pg_get_functiondef('public.log_outside_assistant_team_chat_message(uuid,uuid)'::regprocedure))>0
  and position('agent_id' in pg_get_functiondef('public.log_outside_assistant_team_chat_message(uuid,uuid)'::regprocedure))>0
  and position('via' in pg_get_functiondef('public.log_outside_assistant_team_chat_message(uuid,uuid)'::regprocedure))>0
  and position('body' in pg_get_functiondef('public.log_outside_assistant_team_chat_message(uuid,uuid)'::regprocedure))=0
);
