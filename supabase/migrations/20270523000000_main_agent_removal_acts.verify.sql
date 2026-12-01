-- #1136, the first step: a removal the main Agent carried out removes the Agent's row and its Conversations and becomes
-- the Activity log's agent_removed row, once and only for an Administrator. This file runs against the final schema.
select json_build_object(
 'records',to_regprocedure('public.record_main_agent_removal(uuid,text,uuid,uuid,text,double precision)') is not null
  and has_function_privilege('service_role','public.record_main_agent_removal(uuid,text,uuid,uuid,text,double precision)','execute')
  and not has_function_privilege('authenticated','public.record_main_agent_removal(uuid,text,uuid,uuid,text,double precision)','execute')
  and not has_function_privilege('anon','public.record_main_agent_removal(uuid,text,uuid,uuid,text,double precision)','execute'),
 'once_per_act',pg_get_functiondef('public.record_main_agent_removal(uuid,text,uuid,uuid,text,double precision)'::regprocedure)
  ~ 'details->>''act''=act',
 'administrator_only',pg_get_functiondef('public.record_main_agent_removal(uuid,text,uuid,uuid,text,double precision)'::regprocedure)
  ~ 'was_company_owner_at',
 'never_the_main_agent',pg_get_functiondef('public.record_main_agent_removal(uuid,text,uuid,uuid,text,double precision)'::regprocedure)
  ~ 'hermesMainAgent',
 'role_at_time',to_regprocedure('public.was_company_owner_at(uuid,uuid,double precision)') is not null
  and not has_function_privilege('authenticated','public.was_company_owner_at(uuid,uuid,double precision)','execute')
);
