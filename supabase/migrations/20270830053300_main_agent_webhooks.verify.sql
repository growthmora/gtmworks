-- #5330: an act on a webhook the main Agent carried out becomes one Activity log row, written once and only for an
-- Administrator. This file runs against the final schema.
select json_build_object(
 'records',to_regprocedure('public.record_main_agent_webhook(uuid,text,uuid,uuid,text,text,text,double precision)') is not null
  and has_function_privilege('service_role','public.record_main_agent_webhook(uuid,text,uuid,uuid,text,text,text,double precision)','execute')
  and not has_function_privilege('authenticated','public.record_main_agent_webhook(uuid,text,uuid,uuid,text,text,text,double precision)','execute')
  and not has_function_privilege('anon','public.record_main_agent_webhook(uuid,text,uuid,uuid,text,text,text,double precision)','execute'),
 'once_per_act',pg_get_functiondef('public.record_main_agent_webhook(uuid,text,uuid,uuid,text,text,text,double precision)'::regprocedure)
  ~ 'details->>''act''=act',
 'administrator_only',pg_get_functiondef('public.record_main_agent_webhook(uuid,text,uuid,uuid,text,text,text,double precision)'::regprocedure)
  ~ 'was_company_owner_at'
);
