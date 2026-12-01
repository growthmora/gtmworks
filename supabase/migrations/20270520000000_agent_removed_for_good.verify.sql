-- #1099, the first step: the profile a removal deletes is asked of the database first, and the removal of the row and
-- its Conversations is one call an Owner's session makes. The previous release's removal keeps its signature. This file
-- runs against the final schema.
select json_build_object(
 'asks_first',to_regprocedure('public.agent_to_remove(uuid,uuid)') is not null
  and has_function_privilege('authenticated','public.agent_to_remove(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.agent_to_remove(uuid,uuid)','execute'),
 'removes_for_good',to_regprocedure('public.remove_agent_for_good(uuid,uuid)') is not null
  and has_function_privilege('authenticated','public.remove_agent_for_good(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.remove_agent_for_good(uuid,uuid)','execute')
  and pg_get_functiondef('public.remove_agent_for_good(uuid,uuid)'::regprocedure) ~ 'delete from public\.conversations',
 'previous_kept',to_regprocedure('public.manage_hermes_agent(uuid,uuid)') is not null and to_regprocedure('public.manage_hermes_agent_leased(uuid,uuid,uuid)') is not null
);
