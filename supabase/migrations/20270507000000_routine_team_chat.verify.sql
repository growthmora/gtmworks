-- #1029: the Routine change check takes the team chat switch's two acts, and stays signed-in only.
select json_build_object(
 'acts',position('routine_team_chat_on' in pg_get_functiondef('public.check_routine_change(uuid,uuid,text,text,text,boolean)'::regprocedure))>0
  and position('routine_team_chat_off' in pg_get_functiondef('public.check_routine_change(uuid,uuid,text,text,text,boolean)'::regprocedure))>0
  and position('routine_deleted' in pg_get_functiondef('public.check_routine_change(uuid,uuid,text,text,text,boolean)'::regprocedure))>0,
 'signed_in_only',has_function_privilege('authenticated','public.check_routine_change(uuid,uuid,text,text,text,boolean)','execute')
  and not has_function_privilege('anon','public.check_routine_change(uuid,uuid,text,text,text,boolean)','execute')
);
