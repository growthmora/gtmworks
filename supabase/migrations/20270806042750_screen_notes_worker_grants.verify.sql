-- #4275: the worker's Screen notes picture pass reads live and closed notes and clears a picture past its time as
-- service_role, and queues each path on the drop list where it already reads and deletes.
select json_build_object(
 'screen_notes_worker_read',has_table_privilege('service_role','public.screen_notes','select'),
 'screen_notes_worker_clear_columns',has_column_privilege('service_role','public.screen_notes','picture','update')
  and has_column_privilege('service_role','public.screen_notes','picture_deleted_at','update')
  and has_column_privilege('service_role','public.screen_notes','updated_at','update')
  and not has_column_privilege('service_role','public.screen_notes','words','update')
  and not has_table_privilege('service_role','public.screen_notes','insert')
  and not has_table_privilege('service_role','public.screen_notes','delete'),
 'picture_drops_worker_queue',has_table_privilege('service_role','public.screen_note_picture_drops','select')
  and has_table_privilege('service_role','public.screen_note_picture_drops','insert')
  and has_table_privilege('service_role','public.screen_note_picture_drops','delete')
  and not has_table_privilege('service_role','public.screen_note_picture_drops','update')
);
