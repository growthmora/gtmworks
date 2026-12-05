-- #1473: the switch is off unless set, nobody but the server writes a Conversation's session id, and it runs as the owner.
select json_build_object(
 'off_by_default',(select column_default='false' and is_nullable='NO' from information_schema.columns where table_schema='public' and table_name='companies' and column_name='conversation_socket'),
 'server_only',has_function_privilege('service_role','public.hold_conversation_session(uuid,uuid,text,text)','execute')
  and not has_function_privilege('authenticated','public.hold_conversation_session(uuid,uuid,text,text)','execute')
  and not has_function_privilege('anon','public.hold_conversation_session(uuid,uuid,text,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.hold_conversation_session(uuid,uuid,text,text)'::regprocedure)
);
