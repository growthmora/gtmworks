-- #3912: the archive field logs the half day (12 hours) beside Off and whole days, and the earlier rules still hold.
select json_build_object(
 'half_day_allowed',position('new_value <> ''0.5''' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0,
 'archive_values_shaped',position('^(off|[1-9][0-9]{0,5})$' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0,
 'about_and_voice_keep_a_digest',position('old_value is not null or (new_value is not null and new_value !~' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0
  and position('{64}' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0,
 'signed_in_only',has_function_privilege('authenticated','public.log_agent_setting(uuid,uuid,text,text,text)','execute')
  and not has_function_privilege('anon','public.log_agent_setting(uuid,uuid,text,text,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure)
);
