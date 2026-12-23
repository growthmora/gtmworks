-- The new part of a Routine's options is one the log takes, and who may write it is as it was.
select json_build_object(
 'only_new_logged',position('only_new' in pg_get_functiondef('public.log_routine_edit(uuid,uuid,text,text,text,uuid,boolean,text)'::regprocedure))>0,
 'edit_for_members',has_function_privilege('authenticated','public.log_routine_edit(uuid,uuid,text,text,text,uuid,boolean,text)','execute'),
 'edit_not_for_anon',not has_function_privilege('anon','public.log_routine_edit(uuid,uuid,text,text,text,uuid,boolean,text)','execute')
);
