-- #1470: an Agent settings row may name the archive setting, with its value before and after (off or the days); every
-- other field still keeps no value; the log stays signed-in only and runs as the owner.
select json_build_object(
 'archive_field',position('''archive''' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0,
 'archive_values_shaped',position('^(off|[1-9][0-9]{0,5})$' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0,
 'other_values_refused',position('old_value is not null or new_value is not null' in pg_get_functiondef('public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure))>0,
 'signed_in_only',has_function_privilege('authenticated','public.log_agent_setting(uuid,uuid,text,text,text)','execute')
  and not has_function_privilege('anon','public.log_agent_setting(uuid,uuid,text,text,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.log_agent_setting(uuid,uuid,text,text,text)'::regprocedure)
);
