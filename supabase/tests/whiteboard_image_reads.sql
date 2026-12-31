begin;
create extension if not exists pgtap with schema extensions;
select plan(4);
-- #5050 (ADR 0091): a whiteboard image's bytes are reached through gtmworks's server alone, which asks the board first
-- (lib/whiteboards/images.mjs). No signed-in person reads, adds or drops an object of the bucket by its path, the
-- Administrator of the board's Company included.
insert into storage.objects(bucket_id,name) values ('whiteboards','b0500000-0000-4000-8000-000000000001/b0500000-0000-4000-8000-000000000002');
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from storage.objects where bucket_id='whiteboards'),0,'an Administrator who knows the path reads no image object');
select throws_ok($$insert into storage.objects(bucket_id,name) values ('whiteboards','b0500000-0000-4000-8000-000000000001/mine')$$,'42501',null,'nor adds one');
-- The Storage API sets this before it deletes: what stops a person then is the bucket having no policy of theirs.
select set_config('storage.allow_delete_query','true',true);
select is_empty($$delete from storage.objects where bucket_id='whiteboards' returning name$$,'nor drops one');
reset role;
select is((select count(*)::int from storage.objects where bucket_id='whiteboards'),1,'the object is there for the server');
select * from finish();
rollback;
