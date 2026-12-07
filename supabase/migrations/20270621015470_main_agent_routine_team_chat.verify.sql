-- #1547: a Routine the main Agent sent to the team chat becomes the Activity log's routine_team_chat_on row, written once
-- and only for an Administrator. This file runs against the final schema.
select json_build_object(
 'records',to_regprocedure('public.record_main_agent_routine_team_chat(uuid,text,uuid,uuid,text,double precision)') is not null
  and has_function_privilege('service_role','public.record_main_agent_routine_team_chat(uuid,text,uuid,uuid,text,double precision)','execute')
  and not has_function_privilege('authenticated','public.record_main_agent_routine_team_chat(uuid,text,uuid,uuid,text,double precision)','execute')
  and not has_function_privilege('anon','public.record_main_agent_routine_team_chat(uuid,text,uuid,uuid,text,double precision)','execute'),
 'once_per_act',pg_get_functiondef('public.record_main_agent_routine_team_chat(uuid,text,uuid,uuid,text,double precision)'::regprocedure)
  ~ 'details->>''act''=act',
 'administrator_only',pg_get_functiondef('public.record_main_agent_routine_team_chat(uuid,text,uuid,uuid,text,double precision)'::regprocedure)
  ~ 'was_company_owner_at'
);
