-- #1473: nobody but the server writes a Conversation's session id, and it runs as the owner. The switch it added was
-- removed by 20270621015111_conversation_runs_removed_cutover.sql (#1511), whose own check proves it gone.
select json_build_object(
 'server_only',has_function_privilege('service_role','public.hold_conversation_session(uuid,uuid,text,text)','execute')
  and not has_function_privilege('authenticated','public.hold_conversation_session(uuid,uuid,text,text)','execute')
  and not has_function_privilege('anon','public.hold_conversation_session(uuid,uuid,text,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.hold_conversation_session(uuid,uuid,text,text)'::regprocedure)
);
