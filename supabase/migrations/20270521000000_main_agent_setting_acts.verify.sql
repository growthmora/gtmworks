-- #1134, the first step: one act of the main Agent's team tools becomes the Activity log's agent_setting_changed row,
-- written once and only for an Administrator. This file runs against the final schema.
select json_build_object(
 'records',to_regprocedure('public.record_main_agent_setting(uuid,text,uuid,uuid,text,jsonb,jsonb,text)') is not null
  and has_function_privilege('service_role','public.record_main_agent_setting(uuid,text,uuid,uuid,text,jsonb,jsonb,text)','execute')
  and not has_function_privilege('authenticated','public.record_main_agent_setting(uuid,text,uuid,uuid,text,jsonb,jsonb,text)','execute')
  and not has_function_privilege('anon','public.record_main_agent_setting(uuid,text,uuid,uuid,text,jsonb,jsonb,text)','execute'),
 'once_per_act',pg_get_functiondef('public.record_main_agent_setting(uuid,text,uuid,uuid,text,jsonb,jsonb,text)'::regprocedure)
  ~ 'details->>''act''=act',
 'serialized',pg_get_functiondef('public.record_main_agent_setting(uuid,text,uuid,uuid,text,jsonb,jsonb,text)'::regprocedure)
  ~ 'pg_advisory_xact_lock',
 'administrator_only',pg_get_functiondef('public.record_main_agent_setting(uuid,text,uuid,uuid,text,jsonb,jsonb,text)'::regprocedure)
  ~ 'm\.role=''owner''',
 'no_instruction_text',pg_get_functiondef('public.record_main_agent_setting(uuid,text,uuid,uuid,text,jsonb,jsonb,text)'::regprocedure)
  ~ 'field is not null and field <> ''instructions'''
);
