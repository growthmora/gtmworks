begin;
create extension if not exists pgtap with schema extensions;
select plan(14);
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

-- The runner acts as the Add-on's role for this transaction alone (rolled back below).
grant plan_board to current_user;
grant usage on schema extensions to plan_board;
set local role plan_board;
set local search_path=public,extensions;
select set_config('plan_board.company','10000000-0000-0000-0000-000000000003',true);
select is((select count(*)::int from public.plan_board_file_drops),0,'the Add-on''s role reads nothing of another Company''s list');
select lives_ok($$insert into public.plan_board_file_drops(company_id,file) values ('10000000-0000-0000-0000-000000000003','0b0a0000-0000-4000-8000-00000000000a')$$,
 'it lists a file of the Company it acts for');
select throws_ok($$insert into public.plan_board_file_drops(company_id,file) values ('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-00000000000b')$$,
 '42501',null,'and of no other');
select throws_ok($$update public.plan_board_file_drops set taken_at=now()$$,'42501',null,'it marks nothing taken');
reset role;

set local role authenticated;
select throws_ok($$select * from public.plan_board_files_to_drop()$$,'42501',null,'no person takes files to delete');
select throws_ok($$select public.plan_board_file_stored('10000000-0000-0000-0000-000000000001','0b0a0000-0000-4000-8000-000000000001')$$,'42501',null,
 'nor confirms an upload');
reset role;

select * from finish();
rollback;
