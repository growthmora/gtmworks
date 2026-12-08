-- #1545: a save can read the newest value one Agent setting logged, to complete a row a failed write missed; About and
-- Voice keep a digest, never their text; a completed archive row may name no value before it. This file runs against the
-- final schema.
select json_build_object(
 'read_for_members',to_regprocedure('public.agent_setting_logged(uuid,uuid,text,text)') is not null
  and has_function_privilege('authenticated','public.agent_setting_logged(uuid,uuid,text,text)','execute')
  and not has_function_privilege('anon','public.agent_setting_logged(uuid,uuid,text,text)','execute')
  and not has_function_privilege('service_role','public.agent_setting_logged(uuid,uuid,text,text)','execute'),
 'about_and_voice_keep_a_digest',position('{64}' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0,
 'archive_before_may_be_unknown',position('old_value is not null and old_value' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0,
 'run_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc where oid in
  ('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure,
   'public.agent_setting_logged(uuid,uuid,text,text)'::regprocedure))
);
