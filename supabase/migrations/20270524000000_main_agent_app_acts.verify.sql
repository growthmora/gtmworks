-- #1135, the first step: one App the main Agent gave becomes the Activity log's app_connected row, written once and only
-- for an Administrator. This file runs against the final schema.
select json_build_object(
 'records',to_regprocedure('public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision)') is not null
  and has_function_privilege('service_role','public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision)','execute')
  and not has_function_privilege('authenticated','public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision)','execute')
  and not has_function_privilege('anon','public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision)','execute'),
 'once_per_act',pg_get_functiondef('public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision)'::regprocedure)
  ~ 'details->>''act''=act',
 'administrator_only',pg_get_functiondef('public.record_main_agent_app(uuid,text,uuid,uuid,text,boolean,double precision)'::regprocedure)
  ~ 'm\.role=''owner'''
);
