-- #5243: the server reads who made a Task, and writes nothing there.
select json_build_object(
 'read',has_column_privilege('service_role','public.kanban_cards','made_by','select') and has_column_privilege('service_role','public.kanban_cards','task_id','select'),
 'no_write',not has_any_column_privilege('service_role','public.kanban_cards','insert,update') and not has_table_privilege('service_role','public.kanban_cards','delete'),
 'nobody_else',not has_any_column_privilege('anon','public.kanban_cards','select')
);
