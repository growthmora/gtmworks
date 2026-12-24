-- #3902: what an Agent may recall in a chat is asked by the server alone.
select json_build_object('server_only',has_function_privilege('service_role','public.agent_recall(uuid,text,text[],text)','execute')
  and not has_function_privilege('authenticated','public.agent_recall(uuid,text,text[],text)','execute')
  and not has_function_privilege('anon','public.agent_recall(uuid,text,text[],text)','execute'));
