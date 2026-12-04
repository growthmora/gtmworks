begin;
create extension if not exists pgtap with schema extensions;
select plan(11);
-- #1455: whom a new Agent works with, as any of its readers is told. R&S Consultations gets a second Administrator and
-- a Contributor beside Omar; Aleem has Omar and one Contributor. Each has a new Agent no Contributor was given.
insert into public.members(company_id,person_id,role) values
 ('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','owner'),
 ('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003','contributor');
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('a4550000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','f4550000-0000-0000-0000-000000000001','Reminder','Reminders',false,'default'),
 ('a4550000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','f4550000-0000-0000-0000-000000000002','Reminder','Reminders',false,'default');
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select results_eq($$select others,everyone from public.agent_audience('10000000-0000-0000-0000-000000000002','a4550000-0000-0000-0000-000000000001')$$,
 $$values (true,false)$$,'two Administrators and a Contributor who lacks it: another sees it, not everyone');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select results_eq($$select others,everyone from public.agent_audience('10000000-0000-0000-0000-000000000002','a4550000-0000-0000-0000-000000000001')$$,
 $$values (true,false)$$,'the second Administrator is told the same');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is_empty($$select * from public.agent_audience('10000000-0000-0000-0000-000000000002','a4550000-0000-0000-0000-000000000001')$$,
 'the Contributor who lacks it is told nothing of it');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.set_agent_visible('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000003','a4550000-0000-0000-0000-000000000001',true)$$,
 'the Administrator gives the Contributor the Agent');
select results_eq($$select others,everyone from public.agent_audience('10000000-0000-0000-0000-000000000002','a4550000-0000-0000-0000-000000000001')$$,
 $$values (true,true)$$,'now every active Member sees it');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select results_eq($$select others,everyone from public.agent_audience('10000000-0000-0000-0000-000000000002','a4550000-0000-0000-0000-000000000001')$$,
 $$values (true,true)$$,'the second Administrator is told the same');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select results_eq($$select others,everyone from public.agent_audience('10000000-0000-0000-0000-000000000002','a4550000-0000-0000-0000-000000000001')$$,
 $$values (true,true)$$,'and the Contributor reads the same rule, though not the others'' access rows');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select results_eq($$select others,everyone from public.agent_audience('10000000-0000-0000-0000-000000000003','a4550000-0000-0000-0000-000000000002')$$,
 $$values (false,false)$$,'one Administrator and a Contributor who lacks it: no one else sees it');
select is_empty($$select * from public.agent_audience('10000000-0000-0000-0000-000000000003','a4550000-0000-0000-0000-000000000001')$$,
 'another Company''s Agent answers nothing');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is_empty($$select * from public.agent_audience('10000000-0000-0000-0000-000000000002','a4550000-0000-0000-0000-000000000001')$$,
 'someone outside the Company learns nothing');
select set_config('request.jwt.claim.sub','',true);
select is_empty($$select * from public.agent_audience('10000000-0000-0000-0000-000000000002','a4550000-0000-0000-0000-000000000001')$$,
 'nor does a caller with no session');

select * from finish();
rollback;
