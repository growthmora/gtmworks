-- #5241: the table is read and written by the functions alone, a person calls them, and an open board is told each mark.
select json_build_object(
 'table',(select relrowsecurity from pg_class where oid = 'public.whiteboard_marks'::regclass) and not has_table_privilege('authenticated','public.whiteboard_marks','select,insert,update,delete')
  and not has_table_privilege('anon','public.whiteboard_marks','select,insert,update,delete') and not has_table_privilege('service_role','public.whiteboard_marks','select,insert,update,delete'),
 'index',to_regclass('public.whiteboard_marks_item') is not null,
 'mark',has_function_privilege('authenticated','public.whiteboard_mark(uuid,uuid,text,jsonb,text,date,bigint)','execute') and not has_function_privilege('anon','public.whiteboard_mark(uuid,uuid,text,jsonb,text,date,bigint)','execute'),
 'unmark',has_function_privilege('authenticated','public.whiteboard_unmark(uuid,uuid,bigint,bigint)','execute') and not has_function_privilege('anon','public.whiteboard_unmark(uuid,uuid,bigint,bigint)','execute'),
 'own',has_function_privilege('authenticated','public.whiteboard_own(uuid,uuid,bigint,uuid,date,bigint)','execute') and not has_function_privilege('anon','public.whiteboard_own(uuid,uuid,bigint,uuid,date,bigint)','execute'),
 'changes',pg_get_functiondef('public.whiteboard_changes(uuid,bigint)'::regprocedure) like '%whiteboard_marks%'
);
