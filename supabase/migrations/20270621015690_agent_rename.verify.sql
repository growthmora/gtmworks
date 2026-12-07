-- #1569: a signed-in person reaches the checks alone; the rename itself is the server's, which names the person and
-- calls it after the Engine's write, and the function checks their Role and the Agent.
select json_build_object(
 'rename_for_the_server_alone',has_function_privilege('service_role','public.rename_agent(uuid,uuid,text,uuid)','execute')
  and not has_function_privilege('authenticated','public.rename_agent(uuid,uuid,text,uuid)','execute')
  and not has_function_privilege('anon','public.rename_agent(uuid,uuid,text,uuid)','execute'),
 'checks_for_people',has_function_privilege('authenticated','public.check_agent_name(uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.check_agent_name(uuid,uuid,text)','execute')
  and not has_function_privilege('authenticated','public.check_agent_rename(uuid,uuid,text,uuid)','execute'),
 'rename_is_definer',(select prosecdef from pg_proc where oid='public.rename_agent(uuid,uuid,text,uuid)'::regprocedure)
);
