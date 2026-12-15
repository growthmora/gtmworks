-- #3418: Your profile. A person changes their own name and photo alone, an Administrator nobody else's; a name is
-- trimmed, never empty and at most 80 characters; a photo is a file of their own folder of the private bucket, read only
-- by people who may read the person, and the Plan board reads both through its people view.
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is(public.set_name('  Salma Adel  '),'Salma Adel','a name is trimmed and kept');
select is((select name from public.people where id=auth.uid()),'Salma Adel','on the person''s own row');
select throws_ok($$select public.set_name('   ')$$,'22023','nameRequired','a blank name is refused');
select is(public.set_name(E'\u00a0\uFEFFSalma Adel\u3000\u000b'),'Salma Adel','trimmed of every white space the server trims, a no-break space included');
select throws_ok($$select public.set_name(E'\u00a0\u2003')$$,'22023','nameRequired','a name of no-break spaces alone is blank');
select throws_ok($$select public.set_name(repeat('a',81))$$,'22023','nameTooLong','a name over 80 characters is refused');
select lives_ok($$select public.set_name(repeat('ع',80))$$,'80 characters are kept');
select throws_ok($$update public.people set photo='20000000-0000-0000-0000-000000000004/'||repeat('a',32)||'.png' where id=auth.uid()$$,'42501',null,'the photo is never written directly');
select is(public.set_photo('20000000-0000-0000-0000-000000000004/'||repeat('a',32)||'.png'),null,'a first photo replaces none');
select is(public.set_photo('20000000-0000-0000-0000-000000000004/'||repeat('b',32)||'.webp'),'20000000-0000-0000-0000-000000000004/'||repeat('a',32)||'.png','a new photo answers the one it replaced');
select throws_ok($$select public.set_photo('20000000-0000-0000-0000-000000000005/'||repeat('a',32)||'.png')$$,'42501','photoNotYours','a file of another person''s folder is refused');
select throws_ok($$insert into storage.objects(bucket_id,name) values ('profile-photos','20000000-0000-0000-0000-000000000005/'||repeat('c',32)||'.png')$$,'42501',null,'nobody writes in another person''s folder');
select lives_ok($$insert into storage.objects(bucket_id,name) values ('profile-photos','20000000-0000-0000-0000-000000000004/'||repeat('b',32)||'.webp')$$,'a person writes in their own folder');
-- A photo no row names any more (the one replaced, or one stored for a save that then failed) is still the person's to
-- remove: the server removes it with their session, through the Storage API (which sets storage.allow_delete_query).
select set_config('storage.allow_delete_query','true',true);
insert into storage.objects(bucket_id,name) values ('profile-photos','20000000-0000-0000-0000-000000000004/'||repeat('d',32)||'.png');
select results_eq($$delete from storage.objects where bucket_id='profile-photos' and name='20000000-0000-0000-0000-000000000004/'||repeat('d',32)||'.png' returning name$$,
 $$values ('20000000-0000-0000-0000-000000000004/'||repeat('d',32)||'.png')$$,'a person removes a photo of theirs no row names');
select is((select count(*)::int from storage.objects where bucket_id='profile-photos' and name like '20000000-0000-0000-0000-000000000005/%'),0,'and reads nothing of another person''s folder their row does not name');
-- An Administrator of the same Company: their own name changes, the other person's stays.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.set_name('Omar')$$,'an Administrator changes their own name');
reset role;
select is((select name from public.people where id='20000000-0000-0000-0000-000000000004'),repeat('ع',80),'another person''s name is never changed by it');
select is((select count(*)::int from pg_proc where proname in ('set_name','set_photo') and pronamespace='public'::regnamespace and pronargs<>1),0,'neither function names a person to change');
-- The Plan board names people and draws their faces through its people view, read as the row is now: a changed name and
-- photo are what its comments, mentions and Members show, and the old name is nowhere.
select set_config('plan_board.company','10000000-0000-0000-0000-000000000001',true);
select is((select name from plan_board.people where person_id='20000000-0000-0000-0000-000000000004'),repeat('ع',80),'the Plan board reads the changed name');
select is((select photo from plan_board.people where person_id='20000000-0000-0000-0000-000000000004'),'20000000-0000-0000-0000-000000000004/'||repeat('b',32)||'.webp','the Plan board reads the photo');
select * from finish();
rollback;
