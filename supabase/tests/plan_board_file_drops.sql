begin;
create extension if not exists pgtap with schema extensions;
select plan(23);
-- #1375: the list of Plan board files no row names (public.plan_board_file_drops). The worker takes a deleted row's
-- file at once and an upload no row took after ten minutes; the gate's check after a write finds an upload the worker
-- took meanwhile and lists it again, untaken; the Add-on's role reaches the list only in the Company it acts for.
delete from public.plan_board_file_drops;
insert into public.plan_board_file_drops(company_id,file,upload,asked_at) values
 ('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-000000000001',true,now()),
 ('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-000000000002',true,now()-interval '11 minutes'),
 ('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-000000000003',false,now());

set local role service_role;
select is((select array_agg(file order by file) from public.plan_board_files_to_drop()),
 '{0b0a0000-0000-4000-8000-000000000002,0b0a0000-0000-4000-8000-000000000003}'::uuid[],
 'the worker takes a deleted row''s file at once and an upload no row took after ten minutes, not a newer upload');
select is((select count(*)::int from public.plan_board_file_drops where taken_at is not null),2,'what it takes is marked taken');
select ok(public.plan_board_file_stored('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-000000000001'),
 'an upload still listed and untaken after its write is the Add-on''s to take');
select ok(not public.plan_board_file_stored('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-000000000002'),
 'one the worker took while the gate was held up is no file');
select is((select row(upload,taken_at is null)::text from public.plan_board_file_drops where file='0b0a0000-0000-4000-8000-000000000002'),
 '(f,t)','it is listed again as a file no row names, untaken');
select is((select array_agg(file) from public.plan_board_files_to_drop() where file='0b0a0000-0000-4000-8000-000000000002'),
 '{0b0a0000-0000-4000-8000-000000000002}'::uuid[],'and the worker''s next pass takes it at once');
select ok(not public.plan_board_file_stored('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-000000000009'),
 'one already gone from the list is no file either');
select is((select count(*)::int from public.plan_board_file_drops where file='0b0a0000-0000-4000-8000-000000000009' and not upload and taken_at is null),1,
 'and is listed again for the worker');
reset role;

-- #1719: a file a row names that is not written to storage yet (public.plan_board_file_writes) holds its own delete and
-- its source's: a copy made from a file deleted meanwhile is written before the source goes, and a copy whose row was
-- deleted before it was written goes once the worker is done with it.
delete from public.plan_board_file_drops;
insert into public.plan_board_file_drops(company_id,file) values
 ('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-000000000011'),
 ('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-000000000012'),
 ('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-000000000013'),
 ('10000000-0000-0000-0000-000000000003','0b0a0000-0000-4000-8000-000000000011');
insert into public.plan_board_file_writes(company_id,file,source) values
 ('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-000000000021','0b0a0000-0000-4000-8000-000000000011'),
 ('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-000000000012','0b0a0000-0000-4000-8000-000000000022');
set local role service_role;
select is((select array_agg(company_id::text||' '||file::text order by company_id,file) from public.plan_board_files_to_drop()),
 '{"10000000-0000-0000-0000-000000000001 0b0a0000-0000-4000-8000-000000000013","10000000-0000-0000-0000-000000000003 0b0a0000-0000-4000-8000-000000000011"}'::text[],
 'the worker takes no file a copy waits to be made from, nor one waiting to be written, and holds no other Company''s file for them');
delete from public.plan_board_file_writes where file in ('0b0a0000-0000-4000-8000-000000000021','0b0a0000-0000-4000-8000-000000000012');
select is((select array_agg(file order by file) from public.plan_board_files_to_drop() where company_id='10000000-0000-0000-0000-000000000001'),
 '{0b0a0000-0000-4000-8000-000000000011,0b0a0000-0000-4000-8000-000000000012,0b0a0000-0000-4000-8000-000000000013}'::uuid[],
 'once the worker wrote them, both go');
select throws_ok($$insert into public.plan_board_file_writes(company_id,file,source) values ('10000000-0000-0000-0000-000000000001',gen_random_uuid(),gen_random_uuid())$$,
 '42501',null,'the server only reads and takes off what waits; the Add-on writes it');
reset role;
select throws_ok($$insert into public.plan_board_file_writes(company_id,file,source,type,bytes) values ('10000000-0000-0000-0000-000000000001',gen_random_uuid(),gen_random_uuid(),'image/png','\x01')$$,
 '23514',null,'a file waits as a copy or as bytes, not both');
delete from public.plan_board_file_drops;
-- Another Company's rows stay, for the Add-on's role not to read them.
insert into public.plan_board_file_drops(company_id,file) values ('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-000000000031');
insert into public.plan_board_file_writes(company_id,file,source) values
 ('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-000000000032','0b0a0000-0000-4000-8000-000000000031');

-- The runner acts as the Add-on's role for this transaction alone (rolled back below).
grant plan_board to current_user;
grant usage on schema extensions to plan_board;
set local role plan_board;
set local search_path=public,extensions;
select set_config('plan_board.company','10000000-0000-0000-0000-000000000003',true);
select is((select count(*)::int from public.plan_board_file_drops),0,'the Add-on''s role reads nothing of another Company''s list');
select is((select count(*)::int from public.plan_board_file_writes),0,'nor of its files waiting to be written');
select lives_ok($$insert into public.plan_board_file_drops(company_id,file) values ('10000000-0000-0000-0000-000000000003','0b0a0000-0000-4000-8000-00000000000a')$$,
 'it lists a file of the Company it acts for');
select throws_ok($$insert into public.plan_board_file_drops(company_id,file) values ('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-00000000000b')$$,
 '42501',null,'and of no other');
select throws_ok($$update public.plan_board_file_drops set taken_at=now()$$,'42501',null,'it marks nothing taken');
select lives_ok($$insert into public.plan_board_file_writes(company_id,file,source) values ('10000000-0000-0000-0000-000000000003','0b0a0000-0000-4000-8000-00000000000c','0b0a0000-0000-4000-8000-00000000000a')$$,
 'it asks a copy of a file of the Company it acts for');
select throws_ok($$insert into public.plan_board_file_writes(company_id,file,source) values ('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-00000000000d','0b0a0000-0000-4000-8000-00000000000a')$$,
 '42501',null,'and of no other');
select throws_ok($$delete from public.plan_board_file_writes$$,'42501',null,'it takes nothing off what waits to be written');
select is((select source from public.plan_board_file_writes where file='0b0a0000-0000-4000-8000-00000000000c' for share),'0b0a0000-0000-4000-8000-00000000000a'::uuid,
 'it holds a row waiting while it copies the file the row names, so the worker cannot take it off before the copy commits');
reset role;

set local role authenticated;
select throws_ok($$select * from public.plan_board_files_to_drop()$$,'42501',null,'no person takes files to delete');
select throws_ok($$select public.plan_board_file_stored('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-000000000001')$$,'42501',null,
 'nor confirms an upload');
reset role;

select * from finish();
rollback;
