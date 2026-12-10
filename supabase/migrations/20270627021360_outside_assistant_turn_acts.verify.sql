-- #2136: the one act function is the signed-in person's alone, runs as its owner with an empty search path, takes only the
-- five acts it names and a Permission request's one of four choices, reads the registered OAuth client's name and the
-- person's consent and no caller's text, and writes no words; the message function is its wrapper.
select json_build_object(
 'function_exists',to_regprocedure('public.log_outside_assistant_act(uuid,uuid,text,text)') is not null,
 'signed_in_only',has_function_privilege('authenticated','public.log_outside_assistant_act(uuid,uuid,text,text)','execute')
  and not has_function_privilege('anon','public.log_outside_assistant_act(uuid,uuid,text,text)','execute')
  and not has_function_privilege('service_role','public.log_outside_assistant_act(uuid,uuid,text,text)','execute'),
 'runs_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
  where oid in ('public.log_outside_assistant_act(uuid,uuid,text,text)'::regprocedure,'public.log_outside_assistant_message(uuid,uuid)'::regprocedure)),
 'names_the_client',position('oauth_clients' in pg_get_functiondef('public.log_outside_assistant_act(uuid,uuid,text,text)'::regprocedure))>0
  and position('oauth_consents' in pg_get_functiondef('public.log_outside_assistant_act(uuid,uuid,text,text)'::regprocedure))>0,
 'writes_no_words',position('body' in pg_get_functiondef('public.log_outside_assistant_act(uuid,uuid,text,text)'::regprocedure))=0,
 'message_is_wrapper',position('log_outside_assistant_act' in pg_get_functiondef('public.log_outside_assistant_message(uuid,uuid)'::regprocedure))>0,
 'message_signed_in_only',has_function_privilege('authenticated','public.log_outside_assistant_message(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.log_outside_assistant_message(uuid,uuid)','execute')
);
