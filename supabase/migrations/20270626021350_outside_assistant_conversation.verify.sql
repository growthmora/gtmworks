-- #2135: the Activity log's `via` holds the Outside assistant's name, nullable as every earlier row leaves it; the new
-- source is one of the log's own; the message row's function is the signed-in person's alone, runs as its owner with an
-- empty search path, writes the person, the Agent and the registered OAuth client's name, never the words, and takes no
-- caller's name. Since #2136 the message function is a wrapper of public.log_outside_assistant_act, which holds the
-- body that rule is read from.
select json_build_object(
 'via_added',exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_log' and column_name='via' and is_nullable='YES'),
 'via_checked',exists(select 1 from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_via_check'),
 'source_kept',position('outside_assistant' in pg_get_constraintdef((select oid from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_source_check')))>0,
 'function_exists',to_regprocedure('public.log_outside_assistant_message(uuid,uuid)') is not null,
 'no_caller_name',position('assistant text' in pg_get_function_arguments('public.log_outside_assistant_message(uuid,uuid)'::regprocedure))=0
  and position('oauth_clients' in pg_get_functiondef('public.log_outside_assistant_act(uuid,uuid,text,text)'::regprocedure))>0
  and position('oauth_consents' in pg_get_functiondef('public.log_outside_assistant_act(uuid,uuid,text,text)'::regprocedure))>0,
 'signed_in_only',has_function_privilege('authenticated','public.log_outside_assistant_message(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.log_outside_assistant_message(uuid,uuid)','execute')
  and not has_function_privilege('service_role','public.log_outside_assistant_message(uuid,uuid)','execute'),
 'runs_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
  where oid='public.log_outside_assistant_message(uuid,uuid)'::regprocedure),
 'sequence_private',not has_sequence_privilege('authenticated','public.outside_assistant_log_seq','usage')
  and not has_sequence_privilege('anon','public.outside_assistant_log_seq','usage'),
 'names_people_only',position('actor_id' in pg_get_functiondef('public.log_outside_assistant_act(uuid,uuid,text,text)'::regprocedure))>0
  and position('agent_id' in pg_get_functiondef('public.log_outside_assistant_act(uuid,uuid,text,text)'::regprocedure))>0
  and position('via' in pg_get_functiondef('public.log_outside_assistant_act(uuid,uuid,text,text)'::regprocedure))>0
  and position('body' in pg_get_functiondef('public.log_outside_assistant_act(uuid,uuid,text,text)'::regprocedure))=0
);
