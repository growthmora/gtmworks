-- #1258: the Routine change check takes the three acts of a Routine's text, model and Skills and keeps the earlier eight;
-- the log of each is signed-in only and runs as the owner.
select json_build_object(
 'acts',position('routine_skills_changed' in pg_get_functiondef('public.check_routine_change(uuid,uuid,text,text,text,boolean)'::regprocedure))>0
  and position('routine_team_chat_off' in pg_get_functiondef('public.check_routine_change(uuid,uuid,text,text,text,boolean)'::regprocedure))>0,
 'signed_in_only',has_function_privilege('authenticated','public.log_routine_edit(uuid,uuid,text,text,text,uuid,boolean,text)','execute')
  and not has_function_privilege('anon','public.log_routine_edit(uuid,uuid,text,text,text,uuid,boolean,text)','execute')
  and not has_function_privilege('service_role','public.log_routine_edit(uuid,uuid,text,text,text,uuid,boolean,text)','execute'),
 'run_as_owner',(select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid='public.log_routine_edit(uuid,uuid,text,text,text,uuid,boolean,text)'::regprocedure)
);
