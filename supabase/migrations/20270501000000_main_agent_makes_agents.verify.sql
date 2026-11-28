-- #885: the send's check names an Owner's session, the Agents the Engine made are added by the server alone, and their
-- Activity lines have names of their own.
select json_build_object(
 'send_names_owner',position('may_use_lead_tools' in pg_get_functiondef('public.start_engine_conversation(uuid,uuid,uuid,text)'::regprocedure))>0,
 'adopt_is_the_servers',has_function_privilege('service_role','public.adopt_engine_agents(uuid,jsonb,uuid)','execute')
  and not has_function_privilege('authenticated','public.adopt_engine_agents(uuid,jsonb,uuid)','execute')
  and not has_function_privilege('anon','public.adopt_engine_agents(uuid,jsonb,uuid)','execute'),
 'log_names',public.log_agent_action('MAIN_MADE_HERMES_AGENT')='agent_made_by_main' and public.log_agent_action('FOUND_HERMES_AGENT')='agent_found'
  and public.log_agent_action('REQUEST_HERMES_AGENT')='agent_requested'
);
