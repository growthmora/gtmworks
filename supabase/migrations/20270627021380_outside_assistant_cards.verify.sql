-- #2138: the Card act's row function is the signed-in person's alone, runs as its owner with an empty search path, takes no
-- caller's assistant name (it reads the registered client the token was issued to) and writes the person, the Card's id,
-- the Agent and `via`, never a title or a body; the name reader is private to the database's own functions.
select json_build_object(
 'made_row_names_assistant',to_regprocedure('public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)') is not null
  and to_regprocedure('public.log_kanban_card_made(uuid,uuid,text,text,text,uuid)') is null
  and has_function_privilege('service_role','public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)','execute')
  and not has_function_privilege('authenticated','public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)','execute')
  and not has_function_privilege('anon','public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)','execute'),
 'function_exists',to_regprocedure('public.log_outside_assistant_card(uuid,text,text,uuid)') is not null,
 'signed_in_only',has_function_privilege('authenticated','public.log_outside_assistant_card(uuid,text,text,uuid)','execute')
  and not has_function_privilege('anon','public.log_outside_assistant_card(uuid,text,text,uuid)','execute')
  and not has_function_privilege('service_role','public.log_outside_assistant_card(uuid,text,text,uuid)','execute'),
 'runs_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
  where oid in ('public.log_outside_assistant_card(uuid,text,text,uuid)'::regprocedure,'public.outside_assistant_name()'::regprocedure)),
 'name_is_private',not has_function_privilege('authenticated','public.outside_assistant_name()','execute')
  and not has_function_privilege('anon','public.outside_assistant_name()','execute')
  and not has_function_privilege('service_role','public.outside_assistant_name()','execute'),
 'no_caller_name',position('assistant' in pg_get_function_arguments('public.log_outside_assistant_card(uuid,text,text,uuid)'::regprocedure))=0
  and position('outside_assistant_name' in pg_get_functiondef('public.log_outside_assistant_card(uuid,text,text,uuid)'::regprocedure))>0
  and position('oauth_consents' in pg_get_functiondef('public.outside_assistant_name()'::regprocedure))>0,
 'names_people_only',position('body' in pg_get_functiondef('public.log_outside_assistant_card(uuid,text,text,uuid)'::regprocedure))=0
  and position('title' in pg_get_functiondef('public.log_outside_assistant_card(uuid,text,text,uuid)'::regprocedure))=0
  and position('via' in pg_get_functiondef('public.log_outside_assistant_card(uuid,text,text,uuid)'::regprocedure))>0
);
