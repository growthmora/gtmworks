-- #5052: the private bucket with no policy of its own, and the list of deleted boards only the server's key reads.
select json_build_object(
 'bucket',exists(select 1 from storage.buckets where id='whiteboards' and not public and file_size_limit=20971520),
 'no_policy',not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and (qual like '%''whiteboards''%' or with_check like '%''whiteboards''%')),
 'drops',(select relrowsecurity from pg_class where oid='public.whiteboard_image_drops'::regclass) and has_table_privilege('service_role','public.whiteboard_image_drops','delete')
  and not has_table_privilege('authenticated','public.whiteboard_image_drops','select'),
 'trigger',exists(select 1 from pg_trigger where tgname='whiteboard_image_drop' and tgrelid='public.whiteboards'::regclass)
);
