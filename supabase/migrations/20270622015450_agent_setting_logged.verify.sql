-- #1545: the Company log keeps one row per change of an Agent setting, and a save can read the newest row for its
-- setting to complete one a failed write missed; About and Voice keep a digest, never their text. This file runs against
-- the final schema.
select json_build_object(
 'read_for_members',to_regprocedure('public.agent_setting_logged(uuid,uuid,text,text)') is not null
  and has_function_privilege('authenticated','public.agent_setting_logged(uuid,uuid,text,text)','execute')
  and not has_function_privilege('anon','public.agent_setting_logged(uuid,uuid,text,text)','execute')
  and not has_function_privilege('service_role','public.agent_setting_logged(uuid,uuid,text,text)','execute'),
 'one_row_per_value',position('logged=new_value' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0
  and position('logged=new_value#>>' in pg_get_functiondef('public.log_engine_setting(uuid,uuid,text,jsonb,jsonb)'::regprocedure))>0,
 'serialized',position('pg_advisory_xact_lock' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0
  and position('pg_advisory_xact_lock' in pg_get_functiondef('public.log_engine_setting(uuid,uuid,text,jsonb,jsonb)'::regprocedure))>0,
 'about_and_voice_keep_a_digest',position('{64}' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0,
 'archive_before_may_be_unknown',position('old_value is not null and old_value' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0,
 'run_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc where oid in
  ('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure,
   'public.log_engine_setting(uuid,uuid,text,jsonb,jsonb)'::regprocedure,
   'public.agent_setting_logged(uuid,uuid,text,text)'::regprocedure))
);
