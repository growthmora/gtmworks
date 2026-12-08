-- #1545: a save reads the value one Agent setting logged and the row it still owes, records a row it owes before
-- writing it, and the row clears that mark; About and Voice keep a digest, never their text. This file runs against the
-- final schema.
select json_build_object(
 'marks_granted',to_regprocedure('public.mark_agent_setting_row(uuid,uuid,text,text,text)') is not null
  and has_function_privilege('authenticated','public.mark_agent_setting_row(uuid,uuid,text,text,text)','execute')
  and not has_function_privilege('anon','public.mark_agent_setting_row(uuid,uuid,text,text,text)','execute')
  and not has_function_privilege('service_role','public.mark_agent_setting_row(uuid,uuid,text,text,text)','execute'),
 'read_for_members',to_regprocedure('public.agent_setting_logged(uuid,uuid,text,text)') is not null
  and has_function_privilege('authenticated','public.agent_setting_logged(uuid,uuid,text,text)','execute')
  and not has_function_privilege('anon','public.agent_setting_logged(uuid,uuid,text,text)','execute')
  and not has_function_privilege('service_role','public.agent_setting_logged(uuid,uuid,text,text)','execute'),
 'rows_owed_are_private',to_regclass('public.agent_setting_owed') is not null
  and (select relrowsecurity from pg_class where oid='public.agent_setting_owed'::regclass)
  and not has_table_privilege('authenticated','public.agent_setting_owed','select')
  and not has_table_privilege('anon','public.agent_setting_owed','select'),
 'row_clears_mark',position('delete from public.agent_setting_owed' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0
  and position('delete from public.agent_setting_owed' in pg_get_functiondef('public.log_engine_setting(uuid,uuid,text,jsonb,jsonb)'::regprocedure))>0,
 'read_names_both',position('''owed''' in pg_get_functiondef('public.agent_setting_logged(uuid,uuid,text,text)'::regprocedure))>0,
 'marks_refuse_secrets',position('secret_like' in pg_get_functiondef('public.mark_agent_setting_row(uuid,uuid,text,text,text)'::regprocedure))>0,
 'about_and_voice_keep_a_digest',position('{64}' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0,
 'archive_before_may_be_unknown',position('old_value is not null and old_value' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0,
 'run_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc where oid in
  ('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure,
   'public.log_engine_setting(uuid,uuid,text,jsonb,jsonb)'::regprocedure,
   'public.agent_setting_logged(uuid,uuid,text,text)'::regprocedure,
   'public.mark_agent_setting_row(uuid,uuid,text,text,text)'::regprocedure))
);
