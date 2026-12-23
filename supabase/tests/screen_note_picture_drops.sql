begin;
create extension if not exists pgtap with schema extensions;
select plan(13);
-- #4275: the Screen notes picture pass (lib/screen-note-pictures.mjs) runs as service_role: it reads live and closed
-- notes, clears a picture past its thirty days, its words kept, and queues the path on screen_note_picture_drops for the
-- worker to remove from the private bucket. Without these grants every pass stopped at "permission denied for table
-- screen_notes", so a picture past its time stayed in the bucket.
select ok(has_table_privilege('service_role','public.screen_notes','select'),'the worker reads the Screen notes');
select ok(has_column_privilege('service_role','public.screen_notes','picture','update')
 and has_column_privilege('service_role','public.screen_notes','picture_deleted_at','update')
 and has_column_privilege('service_role','public.screen_notes','updated_at','update'),'the worker clears a picture and its time');
select ok(not has_column_privilege('service_role','public.screen_notes','words','update')
 and not has_table_privilege('service_role','public.screen_notes','insert')
 and not has_table_privilege('service_role','public.screen_notes','delete'),'the worker changes no words and makes or deletes no note');
select ok(has_table_privilege('service_role','public.screen_note_picture_drops','select')
 and has_table_privilege('service_role','public.screen_note_picture_drops','insert')
 and has_table_privilege('service_role','public.screen_note_picture_drops','delete')
 and not has_table_privilege('service_role','public.screen_note_picture_drops','update'),'the worker queues, reads and clears a drop');
insert into public.screen_notes(id,company_id,person_id,session_id,words,picked_kind,picked_name,page_path,viewport,version,
 state,reason,closed_at,picture,updated_at)
 values('e4275000-0000-4000-8000-000000000001','10000000-0000-0000-0000-000000000001',
  '20000000-0000-0000-0000-000000000003','e4275000-0000-4000-8000-000000000002','Old picture note.','page','Whole page','/',
  '{"width":1280}'::jsonb,'test','closed','Dropped by an Administrator',now()-interval '31 days',
  '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000003/'||repeat('c',32)||'.png','2020-01-01 00:00:00+00');
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
select is((select count(*)::int from public.screen_notes where id='e4275000-0000-4000-8000-000000000001'
 and picture is not null and state in ('live','closed')),1,'the worker reads the note''s picture');
select lives_ok($$insert into public.screen_note_picture_drops(path)
 select picture from public.screen_notes where id='e4275000-0000-4000-8000-000000000001' and picture is not null
 on conflict (path) do nothing$$,'the worker queues the path');
select lives_ok($$update public.screen_notes set picture=null, picture_deleted_at=now(), updated_at=now()
 where id='e4275000-0000-4000-8000-000000000001'
 and picture='10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000003/'||repeat('c',32)||'.png'$$,
 'the worker lets the picture go and clears the note''s row');
select is((select count(*)::int from public.screen_note_picture_drops where path like '%/'||repeat('c',32)||'.png'),1::int,
 'the drop waits on the list');
select lives_ok($$select path from public.screen_note_picture_drops order by dropped_at limit 100$$,'the worker reads the drop list');
select lives_ok($$delete from public.screen_note_picture_drops
 where path='10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000003/'||repeat('c',32)||'.png'$$,
 'the worker clears the drop');
select throws_ok($$update public.screen_notes set words='Changed.'
 where id='e4275000-0000-4000-8000-000000000001'$$,'42501',null,'the worker cannot change a note''s words');
reset role;
select ok((select picture is null and picture_deleted_at is not null and updated_at > '2020-01-01 00:00:00+00'::timestamptz
 from public.screen_notes where id='e4275000-0000-4000-8000-000000000001'),
 'a closed note''s picture past its time is let go and its row cleared');
select is((select count(*)::int from public.screen_note_picture_drops where path like '%/'||repeat('c',32)||'.png'),0::int,
 'and its drop is gone');
select * from finish();
rollback;
