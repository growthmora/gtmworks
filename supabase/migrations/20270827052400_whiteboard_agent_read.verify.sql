-- #5240, #5246: both functions are as they were made here, and who may call them has not changed.
select json_build_object(
 'topic',pg_get_functiondef('public.whiteboard_changes(uuid,bigint)'::regprocedure) like '%''topic''%',
 'read',pg_get_functiondef('public.whiteboard_for_agent(jsonb,text,jsonb)'::regprocedure) like '%whiteboardMoved%',
 'page_function',has_function_privilege('authenticated','public.whiteboard_changes(uuid,bigint)','execute') and not has_function_privilege('anon','public.whiteboard_changes(uuid,bigint)','execute'),
 'agent_function',has_function_privilege('service_role','public.whiteboard_for_agent(jsonb,text,jsonb)','execute') and not has_function_privilege('authenticated','public.whiteboard_for_agent(jsonb,text,jsonb)','execute')
);
