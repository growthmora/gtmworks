begin;
create extension if not exists pgtap with schema extensions;
select plan(3);
-- The creatives bucket keeps each Company's files to its own Members (kept from the old board's work.sql, which left with
-- its tables, #1296): another Company's Member reads none of them and writes none into its folder; its own Member does.
insert into public.company_engines(id,address,key_encrypted) values ('e3821000-0000-4000-8000-000000000008','http://engine:8642','cipher');
insert into public.companies(id,slug,name,engine_id) values ('10000000-0000-0000-0000-000000000099','work-isolated','Test','e3821000-0000-4000-8000-000000000008');
insert into storage.objects(bucket_id,name) values ('creatives','10000000-0000-0000-0000-000000000099/private.png');
set local role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from storage.objects where bucket_id='creatives' and name like '10000000-0000-0000-0000-000000000099/%'),0,'storage select isolated');
select throws_ok($$insert into storage.objects(bucket_id,name) values ('creatives','10000000-0000-0000-0000-000000000099/forbidden.png')$$,'42501',null,'storage insert isolated');
select lives_ok($$insert into storage.objects(bucket_id,name) values ('creatives','10000000-0000-0000-0000-000000000001/allowed.png')$$,'a Member writes into its own Company''s folder');
select * from finish();
rollback;
