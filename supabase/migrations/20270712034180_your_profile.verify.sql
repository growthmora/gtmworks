-- #3418: a person changes their own name and photo alone; the photos are a private bucket of images up to 2 MB, written in
-- the person's own folder alone and read only where the person is; the Plan board's view of people carries the photo.
-- This file runs against the final schema.
select json_build_object(
 'photo_column',exists(select 1 from information_schema.columns where table_schema='public' and table_name='people' and column_name='photo'),
 'photo_not_written_directly',not has_column_privilege('authenticated','public.people','photo','update')
  and not has_column_privilege('authenticated','public.people','name','update'),
 'own_name_only',has_function_privilege('authenticated','public.set_name(text)','execute')
  and not has_function_privilege('anon','public.set_name(text)','execute')
  and position('where id=auth.uid()' in pg_get_functiondef('public.set_name(text)'::regprocedure))>0,
 'own_photo_only',has_function_privilege('authenticated','public.set_photo(text)','execute')
  and not has_function_privilege('anon','public.set_photo(text)','execute')
  and position('photoNotYours' in pg_get_functiondef('public.set_photo(text)'::regprocedure))>0,
 'bucket_private_images',exists(select 1 from storage.buckets where id='profile-photos' and not public and file_size_limit=2097152
  and allowed_mime_types@>array['image/png','image/jpeg','image/webp']),
 'bucket_policies',(select count(*) from pg_policies where schemaname='storage' and tablename='objects' and policyname in ('profile_photo_read','profile_photo_write','profile_photo_remove'))=3,
 'plan_board_sees_photo',exists(select 1 from information_schema.columns where table_schema='plan_board' and table_name='people' and column_name='photo')
);
