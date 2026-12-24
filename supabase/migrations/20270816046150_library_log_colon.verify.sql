-- #4615: a signed-in person still calls the function, and nobody signed out does.
select json_build_object(
 'a_signed_in_person_logs',has_function_privilege('authenticated','public.log_library_change(uuid,uuid,text,text,text)','execute'),
 'nobody_signed_out_logs',not has_function_privilege('anon','public.log_library_change(uuid,uuid,text,text,text)','execute'),
 'a_backslash_is_still_refused',(select position('[[:cntrl:]\\]' in prosrc)>0 from pg_proc where oid='public.log_library_change(uuid,uuid,text,text,text)'::regprocedure)
);
