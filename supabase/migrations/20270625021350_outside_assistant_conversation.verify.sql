-- #2135: the Activity log's `via` holds the Outside assistant's name, nullable as every earlier row leaves it; the new
-- source is one of the log's own; the message row's function is the signed-in person's alone, runs as its owner with an
-- empty search path, and writes the person, the Agent and the assistant, never the words.
select json_build_object(
 'via_added',exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_log' and column_name='via' and is_nullable='YES'),
 'via_checked',exists(select 1 from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_via_check'),
 'source_kept',position('outside_assistant' in pg_get_constraintdef((select oid from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_source_check')))>0,
 'function_exists',to_regprocedure('public.log_outside_assistant_message(uuid,uuid,text)') is not null,
 'signed_in_only',has_function_privilege('authenticated','public.log_outside_assistant_message(uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.log_outside_assistant_message(uuid,uuid,text)','execute')
  and not has_function_privilege('service_role','public.log_outside_assistant_message(uuid,uuid,text)','execute'),
 'runs_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
  where oid='public.log_outside_assistant_message(uuid,uuid,text)'::regprocedure),
 'sequence_private',not has_sequence_privilege('authenticated','public.outside_assistant_log_seq','usage')
  and not has_sequence_privilege('anon','public.outside_assistant_log_seq','usage'),
 'names_people_only',position('actor_id' in pg_get_functiondef('public.log_outside_assistant_message(uuid,uuid,text)'::regprocedure))>0
  and position('agent_id' in pg_get_functiondef('public.log_outside_assistant_message(uuid,uuid,text)'::regprocedure))>0
  and position('via' in pg_get_functiondef('public.log_outside_assistant_message(uuid,uuid,text)'::regprocedure))>0
  and position('body' in pg_get_functiondef('public.log_outside_assistant_message(uuid,uuid,text)'::regprocedure))=0
);
