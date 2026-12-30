-- #5051: the changes Agents made are read by no role directly, the function that acts for a person is the service's alone,
-- and the undo of a turn is a signed-in person's.
select json_build_object(
 'table_closed',(select relrowsecurity from pg_class where oid='public.whiteboard_agent_changes'::regclass)
  and not has_table_privilege('authenticated','public.whiteboard_agent_changes','select') and not has_table_privilege('service_role','public.whiteboard_agent_changes','select'),
 'agent_function',has_function_privilege('service_role','public.whiteboard_for_agent(jsonb,text,jsonb)','execute')
  and not has_function_privilege('authenticated','public.whiteboard_for_agent(jsonb,text,jsonb)','execute') and not has_function_privilege('anon','public.whiteboard_for_agent(jsonb,text,jsonb)','execute'),
 'undo',(select bool_and(has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute'))
  from unnest(array['public.whiteboard_turn(uuid,text)','public.whiteboard_turn_undone(uuid,text)']) f),
 'inner_functions_closed',(select bool_and(not has_function_privilege('authenticated',f,'execute') and not has_function_privilege('service_role',f,'execute'))
  from unnest(array['public.whiteboard_agent()','public.whiteboard_agent_company()','public.whiteboard_reads(public.whiteboards)','public.whiteboard_edits(uuid)','public.whiteboard_thing(jsonb)']) f),
 'columns',(select count(*)=2 from information_schema.columns where table_schema='public' and table_name in ('whiteboards','whiteboard_items') and column_name='agent_id')
);
