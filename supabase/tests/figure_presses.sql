begin;
create extension if not exists pgtap with schema extensions;
select plan(14);
-- #5940: who pressed for a Company's figure. Only an Administrator's press is recorded, as that person's; the Company's Administrators and
-- Managers are told whose each was, nobody of another Company is, and no session writes or reads the table by hand.
-- PQ Learning (1): …01 is its Administrator, …02 a Manager, …03 a Contributor, …04 a Viewer.
create temp table made(press uuid) on commit drop;
grant all on made to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
insert into made select public.press_figure('10000000-0000-0000-0000-000000000001','switch_on');
select is((select count(*)::int from made where press is not null),1,'the Administrator''s press is kept');
select throws_ok($$select public.press_figure('10000000-0000-0000-0000-000000000001','check')$$,'23514',null,'an Agent''s act is no press');
select throws_ok($$select count(*) from public.figure_presses$$,'42501',null,'nobody reads the table by hand');
select throws_ok($$insert into public.figure_presses(company_id,person_id,act) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','target')$$,'42501',null,'nor writes another''s name into it');
select throws_ok($$select * from public.figure_agents('10000000-0000-0000-0000-000000000001')$$,'42501',null,'nor asks the Agents'' names, which the server alone does');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is((select array_agg(person) from public.figure_pressed('10000000-0000-0000-0000-000000000001',array(select press from made))),
 array['Omar'],'a Manager is told whose press it was');
select throws_ok($$select public.press_figure('10000000-0000-0000-0000-000000000001','target')$$,'42501','numbersNotAllowed','and presses nothing');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is((select count(*)::int from public.figure_pressed('10000000-0000-0000-0000-000000000001',array(select press from made))),0,'a Contributor is told of none');
select throws_ok($$select public.press_figure('10000000-0000-0000-0000-000000000001','target')$$,'42501','numbersNotAllowed','nor presses');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is((select count(*)::int from public.figure_pressed('10000000-0000-0000-0000-000000000001',array(select press from made))),0,'nor is a Viewer');
select throws_ok($$select public.press_figure('10000000-0000-0000-0000-000000000001','target')$$,'42501','numbersNotAllowed','nor presses');
-- A press of one Company is none of another's, for its Administrator as well.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from public.figure_pressed('10000000-0000-0000-0000-000000000002',array(select press from made))),0,'another Company is told of none');
reset role;
select is((select count(*)::int from public.figure_presses),1,'what was refused wrote nothing');
set local role anon;
select throws_ok($$select public.press_figure('10000000-0000-0000-0000-000000000001','target')$$,'42501',null,'nobody signed out presses');
reset role;
select * from finish();
rollback;
