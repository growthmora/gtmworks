-- #1470: an Agent settings row may name the archive setting, with its value before and after (off or the days); every
-- other field still keeps no value; the log stays signed-in only and runs as the owner.
-- #1545: every other field keeps no text; About and Voice keep a digest of the value the Engine keeps, so a save can read
-- it back and complete a row a failed write missed.
select json_build_object(
 'archive_field',position('''archive''' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0,
 'archive_values_shaped',position('^(off|[1-9][0-9]{0,5})$' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0,
 'about_and_voice_keep_a_digest',position('old_value is not null or (new_value is not null and new_value !~' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0
  and position('{64}' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0,
 'signed_in_only',has_function_privilege('authenticated','public.log_agent_setting(uuid,uuid,text,text,text)','execute')
  and not has_function_privilege('anon','public.log_agent_setting(uuid,uuid,text,text,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure)
);
