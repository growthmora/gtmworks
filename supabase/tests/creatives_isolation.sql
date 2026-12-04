begin;
create extension if not exists pgtap with schema extensions;
select plan(9);
-- The creatives bucket keeps each Company's files to its own Members (kept from the old board's work.sql, which left with
-- its tables, #1296): another Company's Member reads none of them and writes none into its folder; its own Member does.
insert into public.company_engines(id,address,key_encrypted) values ('e3821000-0000-4000-8000-000000000008','http://engine:8642','cipher');
insert into public.companies(id,slug,name,engine_id) values ('10000000-0000-0000-0000-000000000099','work-isolated','Test','e3821000-0000-4000-8000-000000000008');
insert into storage.objects(bucket_id,name) values ('creatives','10000000-0000-0000-0000-000000000099/private.png');
-- #1296: the old board's files stay in storage after its tables are dropped, closed to every person: a Card's own folder
-- and any other folder but conversations/ and channels/, which keep their own policies. The Company's top folder stays
-- its Members'.
insert into storage.objects(bucket_id,name) values ('creatives','10000000-0000-0000-0000-000000000001/42/brief.png'),
 ('creatives','10000000-0000-0000-0000-000000000001/42/v2/brief.png'),('creatives','10000000-0000-0000-0000-000000000001/drafts/brief.png'),
 ('creatives','10000000-0000-0000-0000-000000000001/top.png');
set local role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from storage.objects where bucket_id='creatives' and name like '10000000-0000-0000-0000-000000000099/%'),0,'storage select isolated');
select throws_ok($$insert into storage.objects(bucket_id,name) values ('creatives','10000000-0000-0000-0000-000000000099/forbidden.png')$$,'42501',null,'storage insert isolated');
select lives_ok($$insert into storage.objects(bucket_id,name) values ('creatives','10000000-0000-0000-0000-000000000001/allowed.png')$$,'a Member writes into its own Company''s folder');
select is((select count(*)::int from storage.objects where bucket_id='creatives' and name like '10000000-0000-0000-0000-000000000001/42/%'),0,
 'no Member reads a file in an old Card''s folder, though the Card is gone');
select is((select count(*)::int from storage.objects where bucket_id='creatives' and name='10000000-0000-0000-0000-000000000001/drafts/brief.png'),0,
 'no Member reads a file in another folder the old board kept');
select is((select count(*)::int from storage.objects where bucket_id='creatives' and name='10000000-0000-0000-0000-000000000001/top.png'),1,
 'a Member still reads a file at the Company''s top folder');
select throws_ok($$insert into storage.objects(bucket_id,name) values ('creatives','10000000-0000-0000-0000-000000000001/42/new.png')$$,'42501',null,
 'no Member writes into an old Card''s folder');
select throws_ok($$insert into storage.objects(bucket_id,name) values ('creatives','10000000-0000-0000-0000-000000000001/drafts/new.png')$$,'42501',null,
 'no Member writes into another folder the old board kept');
reset role;
select is((select count(*)::int from storage.objects where bucket_id='creatives' and name like '10000000-0000-0000-0000-000000000001/%/brief.png'),3,
 'the old board''s files stay in storage');
select * from finish();
rollback;
