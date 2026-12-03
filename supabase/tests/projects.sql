begin;
create extension if not exists pgtap with schema extensions;
select plan(7);
-- The old board's part of this test left with its tables (#1296).
-- Company 1 is RS Learning, company 3 is Aleem. The manager belongs to company 1 only; the owner belongs to both.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select lives_ok($$insert into public.work_projects(company_id,name,goal) values ('10000000-0000-0000-0000-000000000001','Spring launch','Sell the spring course')$$,'a manager creates a project with a goal');
select is((select status from public.work_projects where name='Spring launch'),'active','a new project is active');
select throws_ok($$insert into public.work_projects(company_id,name) values ('10000000-0000-0000-0000-000000000001','   ')$$,'23514',null,'a project needs a name');
select throws_ok($$insert into public.work_projects(company_id,name) values ('10000000-0000-0000-0000-000000000003','Not mine')$$,'42501',null,'a person cannot create a project in a company they do not belong to');
select throws_ok($$update public.work_projects set company_id='10000000-0000-0000-0000-000000000003' where name='Spring launch'$$,'42501',null,'a project never changes company');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$insert into public.work_projects(company_id,name) values ('10000000-0000-0000-0000-000000000003','Aleem project')$$,'an owner of both companies creates a project in the second');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is((select count(*)::int from public.work_projects where company_id='10000000-0000-0000-0000-000000000003'),0,'a person outside the company cannot read its projects');
select * from finish();
rollback;
