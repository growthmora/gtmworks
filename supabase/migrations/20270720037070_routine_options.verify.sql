-- A one-time schedule and the two new acts are checked, and the options act's log row names its parts.
select json_build_object(
 'options_act',position('routine_options_changed' in pg_get_functiondef('public.check_routine_change(uuid,uuid,text,text,text,boolean)'::regprocedure))>0,
 'blueprint_act',position('routine_blueprint_used' in pg_get_functiondef('public.check_routine_change(uuid,uuid,text,text,text,boolean)'::regprocedure))>0,
 'once_schedule',position('T([01][0-9]|2[0-3])' in pg_get_functiondef('public.check_routine_change(uuid,uuid,text,text,text,boolean)'::regprocedure))>0,
 'options_logged',position('routine_options_changed' in pg_get_functiondef('public.log_routine_edit(uuid,uuid,text,text,text,uuid,boolean,text)'::regprocedure))>0,
 'edit_for_members',has_function_privilege('authenticated','public.log_routine_edit(uuid,uuid,text,text,text,uuid,boolean,text)','execute'),
 'edit_not_for_anon',not has_function_privilege('anon','public.log_routine_edit(uuid,uuid,text,text,text,uuid,boolean,text)','execute')
);
