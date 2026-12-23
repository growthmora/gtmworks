begin;
create extension if not exists pgtap with schema extensions;
select plan(38);
-- #4104 (ADR 0077): a person reads their own Screen notes, an Administrator their Company's, nobody else any; the
-- picture is private in the same folders; a Guest writes none; a Member's notes wait for an Administrator, an
-- Administrator's go on, and the state changes keep the times.
select has_table('public','screen_notes','the Screen notes table exists');
select has_table('public','screen_note_picture_drops','the picture drop list exists');
select ok(exists(select 1 from storage.buckets where id='screen-notes' and not public and file_size_limit=2097152),'the picture bucket is private and at most 2 MB');
select ok((select count(*)=3 from pg_policies where schemaname='storage' and tablename='objects' and policyname in ('screen_note_picture_read','screen_note_picture_write','screen_note_picture_remove')),'the bucket has its read, write and remove policies');
select ok(has_function_privilege('authenticated','public.save_screen_note(uuid,uuid,text,text,text,text,text,jsonb,text,jsonb,text,jsonb,text,boolean,text)','execute')
 and not has_function_privilege('anon','public.save_screen_note(uuid,uuid,text,text,text,text,text,jsonb,text,jsonb,text,jsonb,text,boolean,text)','execute'),'only a signed-in person saves a note');
select ok(not has_table_privilege('authenticated','public.screen_notes','insert') and not has_table_privilege('authenticated','public.screen_notes','update') and not has_table_privilege('authenticated','public.screen_notes','delete'),'a signed-in person writes no row directly');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select lives_ok($$select public.save_screen_note('10000000-0000-0000-0000-000000000001','d4104000-0000-4000-8000-000000000001'::uuid,'Filter is wrong.','element','Filter','button','<button>Filter</button>','{"left":1}'::jsonb,'/home','{"width":1280}'::jsonb,'test','[]'::jsonb,null,false,null)$$,'a Contributor saves their own note');
select is((select count(*)::int from public.screen_notes where words='Filter is wrong.'),1,'the Contributor reads their own note');
select throws_ok($$insert into public.screen_notes(company_id,person_id,session_id,words,picked_kind,picked_name,page_path,viewport,version) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003',gen_random_uuid(),'x','page','Whole page','/','{}','test')$$,'42501',null,'a direct insert is refused');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select lives_ok($$select public.save_screen_note('10000000-0000-0000-0000-000000000001','d4104000-0000-4000-8000-000000000002'::uuid,'Manager note.','page','Whole page',null,null,null,'/log','{"width":1280}'::jsonb,'test','[]'::jsonb,null,false,null)$$,'a Manager saves their own note');
select is((select count(*)::int from public.screen_notes),1,'a Manager reads only their own note, never another Member''s');
select is(public.send_screen_notes('10000000-0000-0000-0000-000000000001','d4104000-0000-4000-8000-000000000002'::uuid),1,'sending a Manager''s session sends one note');
select is((select state from public.screen_notes where words='Manager note.'),'waiting','a Manager''s sent note waits for an Administrator');
select throws_ok($$select public.decide_screen_note((select id from public.screen_notes where words='Manager note.'),true,null)$$,'42501','screenNoteNotAllowed','a Manager cannot approve a waiting note');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from public.screen_notes),2,'the Administrator reads the Company''s notes');
select lives_ok($$select public.decide_screen_note((select id from public.screen_notes where words='Manager note.'),true,null)$$,'the Administrator approves the waiting note');
select is((select state from public.screen_notes where words='Manager note.'),'sent','the approved note goes on as sent');
select lives_ok($$select public.set_screen_note_state((select id from public.screen_notes where words='Manager note.'),'building','https://example.test/1',null,null)$$,'the assistant marks the sent note building');
select lives_ok($$select public.set_screen_note_state((select id from public.screen_notes where words='Manager note.'),'ready','https://example.test/1',null,null)$$,'the assistant marks it ready');
select lives_ok($$select public.set_screen_note_state((select id from public.screen_notes where words='Manager note.'),'live','https://example.test/1',null,null)$$,'the assistant marks it live');
select ok((select ready_at is not null and live_at is not null from public.screen_notes where words='Manager note.'),'the times it became ready and live are kept');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select lives_ok($$select public.send_back_screen_note((select id from public.screen_notes where words='Manager note.'),'Still broken.')$$,'Still not fixed sends a live note back');
select ok((select state='sent' and sent_back_count=1 and sent_back_at is not null and words like '%Still broken.%' and live_at is null from public.screen_notes where words like '%Still broken.%'),'it goes back as sent with the new words and the sent-back time');
-- The picture follows the same rule from the private bucket: its owner writes it in their own folder, its owner and the
-- Company's Administrator read it, nobody else does.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select lives_ok($$insert into storage.objects(bucket_id,name) values ('screen-notes','10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000003/'||repeat('a',32)||'.png')$$,'a Member writes their own picture folder');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is((select count(*)::int from storage.objects where bucket_id='screen-notes' and name like '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000003/%'),0,'another Member reads no picture');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from storage.objects where bucket_id='screen-notes' and name like '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000003/%'),1,'the Administrator reads the picture');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is((select count(*)::int from public.screen_notes),0,'a Viewer reads none of others'' notes');
select is((select count(*)::int from storage.objects where bucket_id='screen-notes' and name like '10000000-0000-0000-0000-000000000001/20000000-0000-0000-0000-000000000003/%'),0,'a Viewer reads no picture');
-- A note is its person's while they are a Member: one removed since writes nothing more in it.
reset role;
update public.screen_notes set state='needs_answer',question='Which filter?' where words='Filter is wrong.';
update public.screen_notes set state='ready',words='Manager note.' where person_id='20000000-0000-0000-0000-000000000002';
update public.members set removed_at=now() where company_id='10000000-0000-0000-0000-000000000001' and person_id in ('20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003');
select set_config('test.ready',(select id::text from public.screen_notes where words='Manager note.'),true),set_config('test.asked',(select id::text from public.screen_notes where words='Filter is wrong.'),true);
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.send_back_screen_note(current_setting('test.ready')::uuid,'More.')$$,'P0002','screenNoteNotFound','one removed since sends no note back');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select throws_ok($$select public.answer_screen_note(current_setting('test.asked')::uuid,'More.')$$,'P0002','screenNoteNotFound','and answers none');
reset role;
select results_eq($$select state,words from public.screen_notes order by words$$,$$values('needs_answer','Filter is wrong.'),('ready','Manager note.')$$,'both notes stay as they were');
update public.members set removed_at=null where company_id='10000000-0000-0000-0000-000000000001' and person_id in ('20000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003');
set local role authenticated;
select lives_ok($$select public.answer_screen_note(current_setting('test.asked')::uuid,'The first one.')$$,'a Member answers theirs');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select lives_ok($$select public.send_back_screen_note(current_setting('test.ready')::uuid,'More.')$$,'and sends theirs back');
reset role;
select is((select count(*) from public.screen_notes where state='sent'),2::bigint,'and both go on');
-- #4594: each writing holds 5,000 characters, the note's own and every "Still not fixed" after it.
update public.screen_notes set state='live',sent_back_count=0,words=repeat('a',5000) where id=current_setting('test.ready')::uuid;
set local role authenticated;
select lives_ok($$select public.send_back_screen_note(current_setting('test.ready')::uuid,repeat('b',5000))$$,'a note as long as one may be is sent back with as much again');
reset role;
select ok((select words=repeat('a',5000)||E'\n'||repeat('b',5000) from public.screen_notes where id=current_setting('test.ready')::uuid),'and keeps both whole');
-- One removed since neither edits nor deletes the note they had saved.
update public.screen_notes set state='saved',sent_back_count=0,words='Mine.' where id=current_setting('test.ready')::uuid;
update public.members set removed_at=now() where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000002';
set local role authenticated;
select throws_ok($$select public.edit_screen_note(current_setting('test.ready')::uuid,'Changed.')$$,'P0002','screenNoteNotFound','one removed since edits no note');
select throws_ok($$select public.delete_screen_note(current_setting('test.ready')::uuid)$$,'P0002','screenNoteNotFound','and deletes none');
reset role;
select * from finish();
rollback;
