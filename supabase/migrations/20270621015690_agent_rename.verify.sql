-- #1569: only a signed-in person reaches the rename, and the function itself checks their Role and the Agent.
select json_build_object(
 'rename_for_people_alone',has_function_privilege('authenticated','public.rename_agent(uuid,uuid,text)','execute')
  and has_function_privilege('authenticated','public.check_agent_name(uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.rename_agent(uuid,uuid,text)','execute')
  and not has_function_privilege('anon','public.check_agent_name(uuid,uuid,text)','execute'),
 'rename_is_definer',(select prosecdef from pg_proc where oid='public.rename_agent(uuid,uuid,text)'::regprocedure)
);
